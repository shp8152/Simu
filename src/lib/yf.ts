import YahooFinance from 'yahoo-finance2';

// Create a single YahooFinance instance for server routes
// suppressNotices silences the deprecated historical() notice if it appears
const yf = new YahooFinance({ suppressNotices: ['ripHistorical'] });

export default yf;
