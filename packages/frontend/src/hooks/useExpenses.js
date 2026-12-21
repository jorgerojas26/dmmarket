import {
    fetchExpenseCategories,
    fetchExpenseChecklist,
    fetchExpenseRecurrences,
    fetchExpenseSummary,
    fetchExpenses,
    fetchExpenseVendors,
} from 'api/expenses';
import useSWR from 'hooks/swr-wrapper';
import { useSWRConfig } from 'swr';

export function useExpenseSummary(filters) {
    return useSWR(['expense-summary', JSON.stringify(filters)], () => fetchExpenseSummary(filters), {
        revalidateOnFocus: true,
    });
}

export function useExpenses(filters) {
    return useSWR(['expenses', JSON.stringify(filters)], () => fetchExpenses(filters), { revalidateOnFocus: true });
}

export function useExpenseCategories(enabled = true) {
    return useSWR(enabled ? 'expense-categories' : null, fetchExpenseCategories);
}

export function useExpenseVendors(enabled = true) {
    return useSWR(enabled ? 'expense-vendors' : null, fetchExpenseVendors);
}

export function useExpenseRecurrences(enabled = true) {
    return useSWR(enabled ? 'expense-recurrences' : null, fetchExpenseRecurrences, { revalidateOnFocus: true });
}

export function useExpenseChecklist(mes) {
    return useSWR(['expense-checklist', mes], () => fetchExpenseChecklist(mes), { revalidateOnFocus: true });
}

const EXPENSE_KEYS = ['expenses', 'expense-summary', 'expense-checklist'];

export function useRefreshExpenses() {
    const { mutate: globalMutate } = useSWRConfig();
    return () => globalMutate((key) => Array.isArray(key) && EXPENSE_KEYS.includes(key[0]));
}
