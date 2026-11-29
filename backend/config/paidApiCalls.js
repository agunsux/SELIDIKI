function paidApiCallsEnabled(env = process.env) {
  return env.NODE_ENV !== 'test' && Boolean(env.BANK_VALIDATION_API_KEY?.trim());
}

module.exports = { paidApiCallsEnabled };