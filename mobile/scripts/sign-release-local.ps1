#Requires -Version 5.1
[CmdletBinding()]
param([string]$FlutterPath, [string]$KeytoolPath, [string]$AndroidSdkPath)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$mobile = Split-Path -Parent $PSScriptRoot
$android = Join-Path $mobile 'android'
$properties = Join-Path $android 'key.properties'
$keyDir = 'C:\Users\RYZEN\selidiki-keys'
$key = Join-Path $keyDir 'selidiki-upload.jks'
$alias = 'selidiki-upload'
$id = [guid]::NewGuid().ToString('N')
$tempKey = Join-Path $keyDir "selidiki-upload-$id.jks"
$tempProperties = Join-Path $android ".key-properties-$id.tmp"
$secure = $confirmation = $password = $second = $serialized = $null
$oldJava = $env:JAVA_HOME
$oldAndroid = $env:ANDROID_HOME
$oldSdk = $env:ANDROID_SDK_ROOT
$oldPath = $env:Path
$oldAnalytics = $env:FLUTTER_SUPPRESS_ANALYTICS

function Get-LocalProperty([string]$Name) {
    $file = Join-Path $android 'local.properties'
    if (Test-Path -LiteralPath $file -PathType Leaf) {
        $prefix = '^\s*' + [regex]::Escape($Name) + '\s*=\s*(.+)$'
        foreach ($line in Get-Content -LiteralPath $file) {
            if ($line -match $prefix) { return ($Matches[1].Trim().Replace('\\', '\').Replace('\:', ':')) }
        }
    }
}

function Get-CommandPath([string]$Name) {
    Get-Command $Name -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty Source
}

function Find-File([string]$Override, [string[]]$Candidates, [string]$Name) {
    if ($Override) { $Candidates = @($Override) }
    foreach ($candidate in $Candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate -PathType Leaf)) {
            return (Get-Item -LiteralPath $candidate).FullName
        }
    }
    throw "$Name tidak ditemukan. Periksa path toolchain atau berikan parameter path eksplisit."
}

function Unwrap([Security.SecureString]$Value) {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Value)
    try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
}

function Invoke-Keytool([string[]]$Arguments, [string]$Failure, [switch]$UsePassword) {
    $info = New-Object Diagnostics.ProcessStartInfo
    $info.FileName = $KeytoolPath
    # Each argument is quoted; escape quotes and backslashes per Windows argv rules.
    $info.Arguments = ($Arguments | ForEach-Object {
        '"' + ($_ -replace '(\\*)"', '$1$1\"' -replace '(\\+)$', '$1$1') + '"'
    }) -join ' '
    $info.UseShellExecute = $false
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    if ($UsePassword) { $info.EnvironmentVariables['SELIDIKI_KEYTOOL_PASSWORD'] = $password }
    $process = $null
    try {
        $process = [Diagnostics.Process]::Start($info)
        $process.StandardInput.Close()
        $stdout = $process.StandardOutput.ReadToEndAsync()
        $stderr = $process.StandardError.ReadToEndAsync()
        $process.WaitForExit()
        $result = $stdout.GetAwaiter().GetResult()
        $null = $stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) { throw $Failure }
        return $result
    } finally {
        if ($UsePassword) { $info.EnvironmentVariables.Remove('SELIDIKI_KEYTOOL_PASSWORD') }
        if ($null -ne $process) { $process.Dispose() }
    }
}

function Get-Digest([string]$Text, [string]$Prefix, [int]$Length) {
    $pattern = '(?im)^\s*' + [regex]::Escape($Prefix) + '\s*:\s*([a-f0-9:]+)\s*$'
    $rows = [regex]::Matches($Text, $pattern)
    if ($rows.Count -ne 1) { throw "Tidak ditemukan tepat satu fingerprint $Prefix." }
    $hex = $rows[0].Groups[1].Value.Replace(':', '').ToUpperInvariant()
    if ($hex.Length -ne $Length) { throw "Panjang fingerprint $Prefix tidak valid." }
    return $hex
}

function Use-PrivateAcl([string]$File) {
    $acl = Get-Acl -LiteralPath $File
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($rule in @($acl.GetAccessRules($true, $false, [Security.Principal.SecurityIdentifier]))) {
        $acl.RemoveAccessRuleSpecific($rule)
    }
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid, 'FullControl', 'Allow'))
    Set-Acl -LiteralPath $File -AclObject $acl
}

function Assert-NotLink([string]$Path) {
    if ((Test-Path -LiteralPath $Path) -and
        ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Path signing tidak boleh berupa tautan atau junction: $Path"
    }
}

Push-Location -LiteralPath $mobile
try {
    $tmp = 'C:\tmp'
    $flutterSdk = Get-LocalProperty 'flutter.sdk'
    $flutterCandidates = @('C:\tmp\selidiki-flutter-3501\bin\flutter.bat')
    foreach ($root in @($flutterSdk, $env:FLUTTER_ROOT, "$HOME\flutter", 'C:\flutter', 'C:\src\flutter')) {
        if ($root) { $flutterCandidates += Join-Path $root 'bin\flutter.bat' }
    }
    $flutterCandidates += Get-CommandPath 'flutter.bat'
    $FlutterPath = Find-File $FlutterPath $flutterCandidates 'flutter.bat'

    $jdkCandidates = @('C:\tmp\selidiki-jdk21\jdk-21.0.13.1+2\bin\keytool.exe')
    if ($env:JAVA_HOME) { $jdkCandidates += Join-Path $env:JAVA_HOME 'bin\keytool.exe' }
    $jdkCandidates += Get-CommandPath 'keytool.exe'
    $jdkCandidates += 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
    if (-not $KeytoolPath -and -not ($jdkCandidates | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Leaf) })) {
        foreach ($root in @($tmp, 'C:\Java', 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Microsoft', 'C:\Program Files\Java', "$HOME\.gradle\jdks")) {
            if (Test-Path -LiteralPath $root -PathType Container) {
                $jdkCandidates += @(Get-ChildItem -LiteralPath $root -Recurse -Filter keytool.exe -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName)
            }
        }
    }
    $KeytoolPath = Find-File $KeytoolPath $jdkCandidates 'keytool.exe'
    $javaBin = Split-Path -Parent $KeytoolPath
    $java = Join-Path $javaBin 'java.exe'
    if (-not (Test-Path -LiteralPath $java -PathType Leaf)) { throw 'java.exe tidak ditemukan di sebelah keytool.exe.' }
    $null = Invoke-Keytool @('-help') 'keytool -help gagal.'

    $sdkRoots = @((Get-LocalProperty 'sdk.dir'), $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, 'C:\tmp\selidiki-android-sdk', "$env:LOCALAPPDATA\Android\Sdk")
    if ($AndroidSdkPath) { $sdkRoots = @($AndroidSdkPath) }
    $AndroidSdkPath = $apksigner = $null
    foreach ($root in $sdkRoots) {
        if (-not $root -or -not (Test-Path -LiteralPath (Join-Path $root 'platforms\android-36\android.jar') -PathType Leaf)) { continue }
        $apksigner = Get-ChildItem -LiteralPath (Join-Path $root 'build-tools') -Directory -ErrorAction SilentlyContinue |
            Where-Object { $_.Name -match '^\d+\.\d+\.\d+$' -and (Test-Path -LiteralPath (Join-Path $_.FullName 'apksigner.bat') -PathType Leaf) } |
            Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
        if ($apksigner) { $AndroidSdkPath = (Get-Item -LiteralPath $root).FullName; break }
    }
    if (-not $apksigner) { throw 'Android SDK (platform 36 dan Build-Tools dengan apksigner.bat) tidak ditemukan.' }
    $apksigner = Join-Path $apksigner.FullName 'apksigner.bat'
    $env:JAVA_HOME = Split-Path -Parent $javaBin
    $env:Path = "$javaBin;$oldPath"
    $env:ANDROID_HOME = $env:ANDROID_SDK_ROOT = $AndroidSdkPath
    $env:FLUTTER_SUPPRESS_ANALYTICS = 'true'

    if (-not (Get-CommandPath 'git.exe')) { throw 'Git tidak ditemukan pada PATH.' }
    $tracked = @(git ls-files -- ':(icase,glob)**/key.properties' ':(icase,glob)**/*.jks' ':(icase,glob)**/*.keystore' ':(icase,glob)**/.key-properties-*.tmp')
    if ($LASTEXITCODE -ne 0 -or $tracked.Count -gt 0) { throw 'Audit Git gagal atau ada file signing di index Git.' }
    foreach ($ignored in @($properties, $tempProperties, (Join-Path $android 'ignore-probe.jks'), (Join-Path $android 'ignore-probe.keystore'))) {
        git check-ignore -q -- $ignored
        if ($LASTEXITCODE -ne 0) { throw 'Aturan ignore signing tidak lengkap.' }
    }

    Assert-NotLink $keyDir
    Assert-NotLink $key
    Assert-NotLink $properties
    [void][IO.Directory]::CreateDirectory($keyDir)
    $create = -not (Test-Path -LiteralPath $key -PathType Leaf)
    if ($create) {
        Write-Warning 'Jika upload key sudah terdaftar di Play Console, batalkan dan pulihkan kunci asli.'
        if ((Read-Host 'Ketik BUAT untuk membuat kunci baru dan mengganti key.properties') -cne 'BUAT') { throw 'Dibatalkan; tidak ada kunci yang dibuat.' }
        $dn = Read-Host 'DN lengkap (Enter = CN=SELIDIKI, OU=Engineering, O=Shinerva, L=Bandung, ST=Jawa Barat, C=ID)'
        if (-not $dn) { $dn = 'CN=SELIDIKI, OU=Engineering, O=Shinerva, L=Bandung, ST=Jawa Barat, C=ID' }
        if ($dn.Length -gt 300 -or $dn -match '[\x00-\x1f]' -or $dn -match '(?i)Android.Debug') { throw 'DN tidak valid.' }
    } elseif (-not (Test-Path -LiteralPath $properties -PathType Leaf)) {
        throw 'Keystore sudah ada. Pulihkan key.properties yang sesuai; keystore tidak akan ditimpa.'
    }

    try {
        $secure = Read-Host 'Password keystore (input tersembunyi)' -AsSecureString
        $password = Unwrap $secure
        $locale = @('-J-Duser.language=en', '-J-Duser.country=US')
        if ($create) {
            if ($password.Length -lt 8 -or [string]::IsNullOrWhiteSpace($password) -or $password -match '[^\x20-\x7e]') {
                throw 'Password PKCS12 baru minimal 8 karakter ASCII tercetak dan bukan spasi saja.'
            }
            $confirmation = Read-Host 'Ulangi password keystore' -AsSecureString
            $second = Unwrap $confirmation
            if (-not [string]::Equals($password, $second, [StringComparison]::Ordinal)) { throw 'Konfirmasi password tidak cocok.' }
            $second = $null
            # Escape every code unit for Properties.load(InputStream), including backslashes and spaces.
            $serialized = -join ($password.ToCharArray() | ForEach-Object { '\u{0:x4}' -f ([int]$_) })
            [IO.File]::WriteAllText($tempProperties, '', [Text.UTF8Encoding]::new($false))
            Use-PrivateAcl $tempProperties
            [IO.File]::WriteAllLines($tempProperties, @("storeFile=$($key.Replace('\', '/'))", "keyAlias=$alias", "storePassword=$serialized", "keyPassword=$serialized"), [Text.UTF8Encoding]::new($false))
            $serialized = $null
            $null = Invoke-Keytool ($locale + @('-genkeypair', '-keystore', $tempKey, '-storetype', 'PKCS12', '-alias', $alias, '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000', '-dname', $dn, '-storepass:env', 'SELIDIKI_KEYTOOL_PASSWORD')) 'Pembuatan keystore gagal; tidak ada password yang dicetak.' -UsePassword
        }
        $certKey = if ($create) { $tempKey } else { $key }
        $keyCert = Invoke-Keytool ($locale + @('-list', '-v', '-keystore', $certKey, '-alias', $alias, '-storepass:env', 'SELIDIKI_KEYTOOL_PASSWORD')) 'Alias atau password keystore tidak valid.' -UsePassword
    } finally {
        $password = $second = $serialized = $null
        if ($null -ne $secure) { $secure.Dispose() }
        if ($null -ne $confirmation) { $confirmation.Dispose() }
        [GC]::Collect()
    }
    if ($keyCert -notmatch '(?im)^Entry type: PrivateKeyEntry\s*$' -or $keyCert -match '(?i)Android Debug') {
        throw 'Keystore tidak berisi private key upload yang bukan Android Debug.'
    }
    $sha1 = Get-Digest $keyCert 'SHA1' 40
    $sha256 = Get-Digest $keyCert 'SHA256' 64
    if ($create) {
        Use-PrivateAcl $tempKey
        [IO.File]::Move($tempKey, $key) # Never overwrite a key created by another process.
        try {
            if ([IO.File]::Exists($properties)) {
                Use-PrivateAcl $properties
                [IO.File]::Replace($tempProperties, $properties, [NullString]::Value)
            } else {
                [IO.File]::Move($tempProperties, $properties)
            }
        } catch {
            throw 'Keystore baru tersimpan, tetapi key.properties gagal dipasang. Jangan hapus keystore. Pulihkan konfigurasi secara lokal dengan password yang baru dimasukkan.'
        }
    }

    # Suppress raw Gradle output because errors may include signing properties.
    foreach ($kind in 'appbundle', 'apk') {
        Write-Host "Build $kind release ..."
        $ErrorActionPreference = 'Continue'
        try { & $FlutterPath --no-version-check build $kind --release --no-pub '--dart-define=API_BASE_URL=https://selidiki.id' *> $null }
        finally { $ErrorActionPreference = 'Stop' }
        if ($LASTEXITCODE -ne 0) { throw "Build $kind gagal. Periksa toolchain, cache dependensi dan konfigurasi signing; output mentah disembunyikan untuk melindungi password." }
    }
    $aab = Get-Item -LiteralPath 'build\app\outputs\bundle\release\app-release.aab'
    $apk = Get-Item -LiteralPath 'build\app\outputs\flutter-apk\app-release.apk'
    $aabCert = Invoke-Keytool ($locale + @('-printcert', '-jarfile', $aab.FullName)) 'Sertifikat AAB tidak dapat dibaca.'
    if ($aabCert -match '(?i)Android Debug') { throw 'AAB ditandatangani dengan Android Debug.' }
    if ((Get-Digest $aabCert 'SHA256' 64) -cne $sha256) { throw 'Fingerprint AAB tidak cocok dengan upload key.' }

    $ErrorActionPreference = 'Continue'
    try { $apkCert = (& $apksigner verify --print-certs $apk.FullName 2>$null | Out-String) }
    finally { $ErrorActionPreference = 'Stop' }
    if ($LASTEXITCODE -ne 0 -or $apkCert -match '(?i)Android Debug') { throw 'Verifikasi APK gagal atau APK ditandatangani dengan Android Debug.' }
    if ((Get-Digest $apkCert 'Signer #1 certificate SHA-256 digest' 64) -cne $sha256 -or $apkCert -match '(?im)^Signer #(?!1\s)\d+ certificate') {
        throw 'Fingerprint atau jumlah signer APK tidak cocok dengan upload key.'
    }

    $aabCert -split '\r?\n' | Where-Object { $_ -match '^\s*Owner:' } | ForEach-Object { Write-Host $_ }
    Write-Host "SHA-1   : $($sha1 -replace '..(?!$)', '$0:')"
    Write-Host "SHA-256 : $($sha256 -replace '..(?!$)', '$0:')"
    foreach ($file in $aab, $apk) { Write-Host ('{0}: {1:N0} byte' -f $file.FullName, $file.Length) }
    Write-Host 'Cocokkan fingerprint upload key di Play Console dan backup .jks ke penyimpanan pribadi terenkripsi.'
} catch {
    # Unexpected failures can contain input or paths from external tools; never echo their details.
    if ($_.FullyQualifiedErrorId -eq $_.Exception.Message) { Write-Host $_.Exception.Message -ForegroundColor Red }
    else { Write-Host 'Signing gagal. Periksa akses file, toolchain, dan artefak lokal. Detail mentah tidak ditampilkan.' -ForegroundColor Red }
    exit 1
} finally {
    foreach ($file in $tempProperties, $tempKey) {
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force -ErrorAction SilentlyContinue }
    }
    $env:JAVA_HOME = $oldJava
    $env:ANDROID_HOME = $oldAndroid
    $env:ANDROID_SDK_ROOT = $oldSdk
    $env:Path = $oldPath
    $env:FLUTTER_SUPPRESS_ANALYTICS = $oldAnalytics
    Pop-Location
}