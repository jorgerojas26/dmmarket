const BASE_URL = '/api/dashboard';

export const fetchDashboardSales = async ({ from, to, showNoe, compareFrom, compareTo, ruta }) => {
    let url = `${BASE_URL}/sales?from=${from}&to=${to}&showNoe=${showNoe}`;
    if (compareFrom && compareTo) {
        url += `&compareFrom=${compareFrom}&compareTo=${compareTo}`;
    }
    if (ruta) {
        url += `&ruta=${encodeURIComponent(ruta)}`;
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Dashboard API error: ${response.status}`);
    return response.json();
};

export const fetchDashboardPareto = async ({
    from,
    to,
    showNoe,
    modo = 'ventas',
    metric,
    sortBy,
    sortDir,
    newSearch,
    newSortBy,
    newSortDir,
    newPage,
    newLimit,
    ruta,
}) => {
    const params = new URLSearchParams({ from, to, showNoe, modo });
    if (ruta) params.set('ruta', ruta);
    if (metric) params.set('metric', metric);
    if (sortBy && sortDir) {
        params.set('sortBy', sortBy);
        params.set('sortDir', sortDir);
    }
    if (newSearch) params.set('newSearch', newSearch);
    if (newSortBy) params.set('newSortBy', newSortBy);
    if (newSortDir) params.set('newSortDir', newSortDir);
    if (newPage) params.set('newPage', String(newPage));
    if (newLimit) params.set('newLimit', String(newLimit));
    const response = await fetch(`${BASE_URL}/pareto?${params.toString()}`);
    if (!response.ok) throw new Error(`Pareto API error: ${response.status}`);
    return response.json();
};

export const fetchDashboardCompare = async ({
    from,
    to,
    showNoe,
    dimension,
    explainBy,
    ids,
    previousFrom,
    previousTo,
}) => {
    const params = new URLSearchParams({ from, to, showNoe, dimension, explainBy });
    ids.forEach((id) => {
        params.append('id', id);
    });
    if (previousFrom && previousTo) {
        params.set('previousFrom', previousFrom);
        params.set('previousTo', previousTo);
    }
    const response = await fetch(`${BASE_URL}/compare?${params.toString()}`);
    if (!response.ok) throw new Error(`Compare API error: ${response.status}`);
    return response.json();
};

export const fetchCompareOptions = async ({ from, to, showNoe, dimension, search }) => {
    const params = new URLSearchParams({ from, to, showNoe, dimension });
    if (search) params.set('search', search);
    const response = await fetch(`${BASE_URL}/compare/options?${params.toString()}`);
    if (!response.ok) throw new Error(`Compare options API error: ${response.status}`);
    return response.json();
};
