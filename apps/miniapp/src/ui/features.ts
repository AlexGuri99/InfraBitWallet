/**
 * Live-UI feature flags.
 *
 * Deliberately typed as booleans (not literals) so the gates stay real conditionals that can be
 * flipped at build time without dead-code assumptions in the type checker.
 */
export interface FeatureFlags {
  /** Market is a static preview list (fake TRX/ETH rows); keep it out of live navigation. */
  marketTab: boolean;
  /** Assistant is an inert shell; keep it out of live navigation. */
  assistantTab: boolean;
}

export const FEATURES: FeatureFlags = {
  marketTab: false,
  assistantTab: false,
};
