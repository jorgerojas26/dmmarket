import {
    fetchConciliationRun,
    fetchConciliationRuns,
    fetchPaymentSubmission,
    fetchPaymentSubmissions,
    fetchReceivableBanks,
    fetchReceivableClient,
    fetchReceivableMethods,
    fetchReceivables,
} from 'api/receivables';
import useSWR from 'swr';

export function useReceivableBanks() {
    return useSWR('receivable-banks', fetchReceivableBanks);
}

export function useReceivableMethods(enabled = true) {
    return useSWR(enabled ? 'receivable-methods' : null, fetchReceivableMethods);
}

export function useReceivables(filters) {
    return useSWR(['receivables', JSON.stringify(filters)], () => fetchReceivables(filters), {
        revalidateOnFocus: true,
    });
}

export function useReceivableClient(id, filters) {
    return useSWR(
        id ? ['receivable-client', id, JSON.stringify(filters)] : null,
        () => fetchReceivableClient(id, filters),
        { revalidateOnFocus: true },
    );
}

export function usePaymentSubmissions(filters) {
    return useSWR(['payment-submissions', JSON.stringify(filters)], () => fetchPaymentSubmissions(filters), {
        revalidateOnFocus: true,
    });
}

export function usePaymentSubmission(id) {
    return useSWR(id ? ['payment-submission', id] : null, () => fetchPaymentSubmission(id), {
        revalidateOnFocus: true,
    });
}

export function useConciliationRuns(filters) {
    return useSWR(['conciliation-runs', JSON.stringify(filters)], () => fetchConciliationRuns(filters), {
        revalidateOnFocus: true,
    });
}

export function useConciliationRun(id) {
    return useSWR(id ? ['conciliation-run', id] : null, () => fetchConciliationRun(id), {
        revalidateOnFocus: true,
        dedupingInterval: 0,
    });
}
