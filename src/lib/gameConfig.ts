// Game-wide settings (edit here to change mode/starting capital)
export const INITIAL_CASH = 10_000; // starting funds for new users
export const ENABLE_BANKRUPTCY = true; // when cash <=0 and no holdings, user is bankrupt and locked
export const ALLOW_EXTERNAL_FUNDS = false; // if false, /api/funds is disabled
export const GAME_MODE: 'turn' | 'time' = 'turn'; // 'turn' uses day offset + Next Day button, 'time' uses real timestamps
export const IS_TURN_MODE = GAME_MODE === 'turn';

// Demo/virtual market settings
// Fixed tickers for demo/mock runs (A-F)
export const DEMO_SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F'];
export const DEMO_DEFAULT_DAYS = 120; // default history length for mock data
export const DEMO_INT_PRICES = true; // round mock prices to integers for simpler demos
export const DEMO_VOLATILITY = 0.8; // 0-1ish: how wiggly mock prices are (avoid extremes)
