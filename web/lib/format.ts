import { NO_DATA } from "./strings";

type Num = number | null | undefined;
const missing = (x: Num): x is null | undefined => x === null || x === undefined || !Number.isFinite(x);

/** A number, or "sin dato" when it is missing. Never invents a value. */
export const num = (x: Num, digits = 0): string =>
  missing(x)
    ? NO_DATA
    : new Intl.NumberFormat("es-ES", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(x);
/** A proportion in [0, 1] as a percentage, or "sin dato". */
export const pct = (x: Num, digits = 1): string => (missing(x) ? NO_DATA : `${num(100 * x, digits)} %`);
/** "k de n", or "sin dato" when either is missing or n = 0. */
export const kOfN = (k: Num, n: Num): string => (missing(k) || missing(n) || n === 0 ? NO_DATA : `${num(k)} de ${num(n)}`);
export const usd = (x: Num): string => (missing(x) ? NO_DATA : `$${num(x)}`);
/** Hours as a label: whole days as "d", otherwise "h". */
export const hours = (h: Num): string => (missing(h) ? NO_DATA : h >= 24 && h % 24 === 0 ? `${num(h / 24)} d` : `${num(h)} h`);
