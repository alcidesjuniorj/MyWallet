import Decimal from "decimal.js";
import type { Num } from "./types";

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_EVEN });

export const D = (v: Num | null | undefined): Decimal =>
  v === null || v === undefined ? new Decimal(0) : new Decimal(v.toString());

export const ZERO = new Decimal(0);

export { Decimal };
