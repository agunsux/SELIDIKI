const verifyWhatsAppConfig = require('../scripts/verifyWhatsAppConfig');

describe('WhatsApp configuration probe', () => {
  const env = {
    WHATSAPP_ACCESS_TOKEN: 'fixture-access-token',
    WHATSAPP_PHONE_NUMBER_ID: '12345',
    WHATSAPP_VERIFY_TOKEN: 'fixture-verify-token',
    WHATSAPP_APP_SECRET: 'fixture-app-secret',
    API_PUBLIC_URL: 'https://selidiki.example',
  };

  afterEach(() => jest.restoreAllMocks());

  test('uses only the challenge credential and excludes credential values from output', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const transport = jest.fn().mockResolvedValue({ status: 200, text: async () => 'selidiki_ping' });
    await expect(verifyWhatsAppConfig(env, transport)).resolves.toBe(true);
    expect(transport).toHaveBeenCalledTimes(1);
    const [[requestUrl, options]] = transport.mock.calls;
    const url = new URL(requestUrl);
    expect(url.origin).toBe(env.API_PUBLIC_URL);
    expect(url.pathname).toBe('/api/v1/webhooks/whatsapp');
    expect(url.searchParams.get('hub.verify_token')).toBe(env.WHATSAPP_VERIFY_TOKEN);
    expect(requestUrl).not.toContain(env.WHATSAPP_ACCESS_TOKEN);
    expect(requestUrl).not.toContain(env.WHATSAPP_APP_SECRET);
    expect(options).toMatchObject({ method: 'GET', redirect: 'manual' });
    const output = log.mock.calls.flat().join('\n');
    for (const value of Object.values(env)) expect(output).not.toContain(value);
  });

  test('does not contact an insecure endpoint or run with missing configuration', async () => {
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const transport = jest.fn();
    await expect(verifyWhatsAppConfig({ ...env, API_PUBLIC_URL: 'http://selidiki.example' }, transport)).resolves.toBe(false);
    await expect(verifyWhatsAppConfig({ ...env, WHATSAPP_VERIFY_TOKEN: '' }, transport)).resolves.toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });
});