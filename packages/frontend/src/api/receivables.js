const BASE = '/api/receivables';

async function request(path, options) {
    const response = await fetch(`${BASE}${path}`, options);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
        const error = new Error(
            body?.error?.message || 'No se pudo comunicar con cuentas por cobrar. Vuelve a intentar.',
        );
        error.status = response.status;
        error.code = body?.error?.code;
        error.reference = body?.error?.reference;
        throw error;
    }
    if (!body) throw new Error('La respuesta de cuentas por cobrar no es válida.');
    return body;
}

const params = (filters) => {
    const query = new URLSearchParams();
    Object.entries(filters).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
    });
    return query.toString();
};

export const fetchReceivableBanks = () => request('/banks');
export const fetchReceivableMethods = () => request('/methods');
export const fetchCollectionCatalog = (type) => request(`/catalogs/${type}`);
export const saveCollectionCatalog = (type, id, body) =>
    request(`/catalogs/${type}${id === null ? '' : `/${encodeURIComponent(id)}`}`, {
        method: id === null ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
export const reorderCollectionCatalog = (type, ids) =>
    request(`/catalogs/${type}/reorder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
    });
export const fetchReceivables = (filters) => request(`?${params(filters)}`);
export const fetchPaymentSubmissions = (filters) => request(`/payments?${params(filters)}`);
export const fetchPaymentSubmission = (id) => request(`/payments/${encodeURIComponent(id)}`);
export const approvePaymentSubmission = (id, body) =>
    request(`/payments/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
export const rejectPaymentSubmission = (id, body) =>
    request(`/payments/${encodeURIComponent(id)}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
export const fetchReceivableClient = (id, filters) => request(`/${encodeURIComponent(id)}?${params(filters)}`);
export const fetchConciliationRuns = (filters) => request(`/conciliation/runs?${params(filters)}`);
export const fetchConciliationRun = (id) => request(`/conciliation/runs/${encodeURIComponent(id)}`);
export const approveVerifiedPayments = (ids, run) =>
    request('/conciliation/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, run }),
    });
export const uploadBankStatement = (file, run) =>
    request(`/conciliation/statements?${params({ filename: file.name, run })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
    });
export const fetchReceivableInvoice = (clientId, invoiceId) =>
    request(`/${encodeURIComponent(clientId)}/invoices/${encodeURIComponent(invoiceId)}`);
const post = (id, endpoint, body) =>
    request(`/${encodeURIComponent(id)}/${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
            body?.type === 'payment'
                ? Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'reason'))
                : body,
        ),
    });
export const previewReceivableOperation = (id, body) => post(id, 'preview', body);
export const executeReceivableOperation = (id, body) => post(id, 'operations', body);
export const registerReceivablePayment = (id, body) => post(id, 'payments', body);

export const fetchReceivableExport = (filters) =>
    fetch(`/api/exports/receivables?${params(filters)}`).then(async (response) => {
        if (!response.ok) throw new Error('No se pudo exportar la cartera autorizada.');
        return response.json();
    });
export const fetchReceivableClientExport = (id, documents) =>
    fetch(`/api/exports/receivables/${encodeURIComponent(id)}?${params({ documents })}`).then(async (response) => {
        if (!response.ok) throw new Error('No se pudo exportar la cuenta autorizada.');
        return response.json();
    });
