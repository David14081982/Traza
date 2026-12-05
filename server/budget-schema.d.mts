import type { AiBudget } from '../src/budgetAi';
export type BudgetCatalogParam = { key: string; label: string; options?: [string, string][]; boolean?: true; min?: number; max?: number };
export type BudgetCatalogConcept = { id: string; name: string; unit: string; params: BudgetCatalogParam[] };
export const BUDGET_CONCEPTS: readonly BudgetCatalogConcept[];
export const SPACE_FINISHES: readonly string[];
export const BUDGET_SCHEMA: Record<string, unknown>;
export const BUDGET_INSTRUCTIONS: string;
export function prepareBudget(value: unknown): AiBudget;
