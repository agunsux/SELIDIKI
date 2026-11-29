// providers/adapters/BankAccountValidationAdapter.js
/**
 * BankAccountValidationAdapter — Pluggable Indonesian Bank Account Holder Validation
 *
 * Compatible with Api.co.id (or similar Indonesia bank validation REST API).
 * - Guarantees ZERO paid HTTP calls in NODE_ENV === 'test' or when API key is unset.
 * - Gracefully falls back to { accountHolderName: null, nameValidated: false }.
 * BANK_VALIDATION_PROVIDER is the registry ID for the Api.co.id-compatible adapter.
 * BANK_VALIDATION_API_URL overrides its endpoint; BANK_VALIDATION_API_KEY enables it.
 * BANK_VALIDATION_TIMEOUT_MS is a positive integer, default 4000 ms.
 */

const { paidApiCallsEnabled } = require('../../config/paidApiCalls');

class BankAccountValidationAdapter {
  static get timeoutMs() {
    const value = Number(process.env.BANK_VALIDATION_TIMEOUT_MS);
    return Number.isInteger(value) && value > 0 && value <= 2147483647 ? value : 4000;
  }

  constructor(options = {}) {
    this.id = options.id || process.env.BANK_VALIDATION_PROVIDER?.trim() || 'indonesia_bank_validation';
    this._apiKey = options.apiKey;
    this._baseUrl =
      options.baseUrl ||
      process.env.BANK_VALIDATION_API_URL ||
      'https://use.api.co.id/validation/indonesia-bank-account';
    this._timeoutMs = options.timeoutMs || BankAccountValidationAdapter.timeoutMs;
    this._initialized = false;
  }

  _isLiveEnabled() {
    return paidApiCallsEnabled() && Boolean((this._apiKey ?? process.env.BANK_VALIDATION_API_KEY).trim());
  }

  async initialize() {
    this._initialized = true;
    return true;
  }

  /**
   * Look up account holder name for a canonical Indonesian bank/e-wallet account.
   * @param {{ bankCode: string, accountNumber: string }} query
   * @returns {Promise<{ accountHolderName: string|null, nameValidated: boolean, providerId: string, fallback: boolean }>}
   */
  async lookup({ bankCode, accountNumber }) {
    if (!this._isLiveEnabled()) {
      return {
        accountHolderName: null,
        nameValidated: false,
        providerId: this.id,
        fallback: true,
      };
    }

    const apiKey = (this._apiKey ?? process.env.BANK_VALIDATION_API_KEY).trim();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this._timeoutMs);

    try {
      const url = new URL(this._baseUrl);
      url.searchParams.set('bank_code', String(bankCode).toLowerCase());
      url.searchParams.set('account_number', String(accountNumber));
      const response = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: {
          'x-api-co-id': apiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        return {
          accountHolderName: null,
          nameValidated: false,
          providerId: this.id,
          fallback: true,
        };
      }

      const payload = await response.json();
      const data = payload?.data || payload || {};
      const holderName =
        data.account_name ||
        data.accountHolderName ||
        data.name ||
        null;
      const isValid = Boolean(
        holderName && (payload?.is_success !== false && data.status !== 'invalid')
      );

      return {
        accountHolderName: isValid ? String(holderName).trim() : null,
        nameValidated: isValid,
        providerId: this.id,
        fallback: false,
      };
    } catch {
      return {
        accountHolderName: null,
        nameValidated: false,
        providerId: this.id,
        fallback: true,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async health() {
    return this._isLiveEnabled();
  }

  async shutdown() {
    this._initialized = false;
  }
}

module.exports = BankAccountValidationAdapter;
