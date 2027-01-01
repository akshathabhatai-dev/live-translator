export const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
export const kilobytes = (bytes: number) => `${Math.round(bytes / 1000)} kB`;
/** Turns cost fractions of a cent, so two decimals would always show zero. */
export const dollars = (cost: number) => `$${cost.toFixed(4)}`;
export const clock = (time: Date) =>
  `${time.toLocaleTimeString('en-GB')}.${String(time.getMilliseconds()).padStart(3, '0')}`;
