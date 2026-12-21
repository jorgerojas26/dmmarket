import { useAuth } from 'auth/context';

export function useExpensesAccess() {
    const { has } = useAuth();
    return {
        canSummarize: has('expenses.summary.read'),
        canList: has('expenses.list.read'),
        canManageExpenses: has('expenses.list.manage'),
        canReadRecurring: has('expenses.recurring.read'),
        canManageRecurring: has('expenses.recurring.manage'),
        canReadCategories: has('expenses.categories.read'),
        canManageCategories: has('expenses.categories.manage'),
    };
}
