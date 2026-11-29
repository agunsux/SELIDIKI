import { ImageResponse } from 'next/og';
export const size = { width: 1200, height: 630 };
export const alt = 'SELIDIKI Check — Cek sebelum percaya';
export const contentType = 'image/png';
export default function Image() {
  return new ImageResponse(<div style={{display:'flex',flexDirection:'column',justifyContent:'center',width:'100%',height:'100%',background:'#12342d',color:'#f4f2e8',padding:90,border:'16px solid #c9ef72'}}>
    <span style={{color:'#c9ef72',fontSize:34,letterSpacing:6}}>SELIDIKI / CHECK</span>
    <span style={{fontSize:93,fontWeight:700,lineHeight:1.05,marginTop:30}}>Cek sebelum percaya.</span>
    <span style={{fontSize:36,marginTop:38}}>Nomor, rekening, dan pesan mencurigakan.</span>
  </div>, size);
}