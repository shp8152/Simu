import YahooFinance from 'yahoo-finance2';

// Allow swapping in a custom mock without touching server code.
// Set env USE_MOCK_YF=1 to load ./yf.mock.ts.
const useMock = process.env.USE_MOCK_YF === '1' || process.env.USE_MOCK_YF === 'true';

let yf: any = null;
if (useMock) {
  try {
    const mod = await import('./yf.mock');
    yf = (mod as any).default ?? mod;
    console.log('[yf] using mock provider (USE_MOCK_YF enabled)');
  } catch (e) {
    console.error('[yf] USE_MOCK_YF set but ./yf.mock.ts not found or failed to load', e);
  }
}

if (!yf) {
  // Create a single YahooFinance instance for server routes
  // suppressNotices silences the deprecated historical() notice if it appears
  yf = new YahooFinance({ suppressNotices: ['ripHistorical'] });
}

export default yf;
