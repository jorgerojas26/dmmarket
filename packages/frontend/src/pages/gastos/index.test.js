import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { annulExpense, createExpense, updateExpense } from 'api/expenses';
import { today } from 'components/Expenses/format';
import { CurrencyRateContext } from 'context/currency_rate';
import { ShowNoeContext } from 'context/show_noe';
import {
    useExpenseCategories,
    useExpenseRecurrences,
    useExpenseSummary,
    useExpenses,
    useExpenseVendors,
} from 'hooks/useExpenses';
import { MemoryRouter } from 'react-router-dom';
import GastosPage from './index';

let mockDenied = [];
function mockHas(capability) {
    return !mockDenied.includes(capability);
}
jest.mock('auth/context', () => ({
    useAuth: () => ({ has: mockHas, can: mockHas, runPrivileged: (work) => work() }),
}));
jest.mock('pages/configuracion/PreferencesRecovery', () => ({ DocumentPreferenceGate: ({ children }) => children }));
jest.mock('components/Sidebar', () => () => null);
jest.mock('@nivo/pie', () => ({ ResponsivePie: () => <div data-testid="pie" /> }));
jest.mock('@nivo/bar', () => ({ ResponsiveBar: () => <div data-testid="bars" /> }));
jest.mock('api/expenses', () => ({
    annulExpense: jest.fn(),
    createExpense: jest.fn(),
    createExpenseRecurrence: jest.fn(),
    createExpenseVendor: jest.fn(),
    updateExpense: jest.fn(),
    updateExpenseRecurrence: jest.fn(),
    fetchExpense: jest.fn(),
}));
jest.mock('hooks/useExpenses', () => ({
    useExpenseSummary: jest.fn(),
    useExpenses: jest.fn(),
    useExpenseCategories: jest.fn(),
    useExpenseRateByDate: () => ({ data: null }),
    useExpenseVendors: jest.fn(),
    useExpenseRecurrences: jest.fn(),
    useRefreshExpenses: () => jest.fn(),
}));

const GROUPS = [
    { key: 'personal', nombre: 'Personal', operativo: true },
    { key: 'local', nombre: 'Local y servicios', operativo: true },
    { key: 'logistica', nombre: 'Logística y transporte', operativo: true },
    { key: 'comercializacion', nombre: 'Comercialización', operativo: true },
    { key: 'administracion', nombre: 'Administración', operativo: true },
    { key: 'impuestos', nombre: 'Impuestos y tasas', operativo: true },
    { key: 'financieros', nombre: 'Financieros', operativo: false },
    { key: 'otros', nombre: 'Otros', operativo: false },
];
const BEHAVIORS = [
    { key: 'fijo', nombre: 'Fijo' },
    { key: 'variable', nombre: 'Variable' },
    { key: 'mixto', nombre: 'Mixto' },
];
const CATEGORIES = [
    { id: 7, nombre: 'Electricidad', grupo: 'local', comportamiento: 'mixto', activa: true },
    { id: 8, nombre: 'Alquiler', grupo: 'local', comportamiento: 'fijo', activa: true },
    { id: 3, nombre: 'Sueldos y salarios', grupo: 'personal', comportamiento: 'fijo', activa: true },
];

const SUMMARY = {
    periodo: { desde: '2026-01-01', hasta: '2026-01-31' },
    ventas: { total: 300, costo: 154, utilidadBruta: 146 },
    gastos: {
        total: 78,
        fijos: 40,
        variables: 15,
        mixtos: 23,
        grupos: [
            {
                key: 'personal',
                nombre: 'Personal',
                operativo: true,
                total: 50,
                categorias: [{ id: 3, nombre: 'Sueldos y salarios', comportamiento: 'fijo', total: 50 }],
            },
            { key: 'local', nombre: 'Local y servicios', operativo: true, total: 20, categorias: [] },
            { key: 'logistica', nombre: 'Logística y transporte', operativo: true, total: 0, categorias: [] },
            { key: 'comercializacion', nombre: 'Comercialización', operativo: true, total: 0, categorias: [] },
            { key: 'administracion', nombre: 'Administración', operativo: true, total: 0, categorias: [] },
            { key: 'impuestos', nombre: 'Impuestos y tasas', operativo: true, total: 5, categorias: [] },
            { key: 'financieros', nombre: 'Financieros', operativo: false, total: 3, categorias: [] },
            { key: 'otros', nombre: 'Otros', operativo: false, total: 0, categorias: [] },
        ],
    },
    indicadores: {
        utilidadOperativa: 71,
        utilidadNeta: 68,
        margenContribucion: 131,
        margenContribucionPct: 43.67,
        puntoEquilibrio: 91.6,
        gastosSobreVentasPct: 26,
    },
    anterior: {
        desde: '2025-12-01',
        hasta: '2025-12-31',
        ventas: 30,
        costo: 10,
        utilidadBruta: 20,
        gastos: 0,
        fijos: 0,
        variables: 0,
        utilidadOperativa: 20,
        utilidadNeta: 20,
    },
    serie: [
        { mes: '2025-08', ventas: 0, utilidadBruta: 0, gastos: 0, utilidadNeta: 0 },
        { mes: '2025-09', ventas: 0, utilidadBruta: 0, gastos: 0, utilidadNeta: 0 },
        { mes: '2025-10', ventas: 0, utilidadBruta: 0, gastos: 0, utilidadNeta: 0 },
        { mes: '2025-11', ventas: 0, utilidadBruta: 0, gastos: 0, utilidadNeta: 0 },
        { mes: '2025-12', ventas: 30, utilidadBruta: 20, gastos: 0, utilidadNeta: 20 },
        { mes: '2026-01', ventas: 300, utilidadBruta: 146, gastos: 78, utilidadNeta: 68 },
    ],
};

const EXPENSE = {
    id: 11,
    fecha: '2026-03-15',
    proveedor: null,
    descripcion: 'Alquiler de marzo',
    moneda: 'USD',
    monto: 120,
    tasa: 1,
    montoUsd: 120,
    iva: null,
    estado: 'vigente',
    motivoAnulacion: null,
    recurrencia: null,
    lineas: [{ idCategoria: 8, categoria: 'Alquiler', grupo: 'local', comportamiento: 'fijo', monto: 120 }],
};

const renderPage = (view = 'utilidad') =>
    render(
        <MemoryRouter initialEntries={[`/gastos?view=${view}&from=2026-01-01&to=2026-01-31`]}>
            <CurrencyRateContext.Provider value={{ currencyRate: { Cambio: 42.125 }, setCurrencyRate: jest.fn() }}>
                <ShowNoeContext.Provider value={{ showNoe: false, loading: false, error: null }}>
                    <GastosPage />
                </ShowNoeContext.Provider>
            </CurrencyRateContext.Provider>
        </MemoryRouter>,
    );

beforeEach(() => {
    jest.clearAllMocks();
    mockDenied = [];
    useExpenseSummary.mockReturnValue({
        data: SUMMARY,
        error: undefined,
        isValidating: false,
        mutate: jest.fn(),
    });
    useExpenses.mockReturnValue({
        data: { data: [EXPENSE], total: 1, totalUsd: 120, pagina: 1, limite: 20 },
        error: undefined,
        isValidating: false,
        mutate: jest.fn(),
    });
    useExpenseCategories.mockReturnValue({
        data: { grupos: GROUPS, comportamientos: BEHAVIORS, data: CATEGORIES },
        error: undefined,
        mutate: jest.fn(),
    });
    useExpenseVendors.mockReturnValue({ data: { data: [] }, mutate: jest.fn() });
    useExpenseRecurrences.mockReturnValue({ data: { data: [] }, error: undefined, mutate: jest.fn() });
});

test('la vista de utilidad muestra el estado de resultados y los indicadores', () => {
    renderPage('utilidad');
    expect(screen.getByRole('heading', { name: 'Utilidad' })).toBeInTheDocument();
    expect(screen.getByText('Utilidad neta')).toBeInTheDocument();
    expect(screen.getByText('Punto de equilibrio')).toBeInTheDocument();
    expect(screen.getAllByText('$68,00').length).toBeGreaterThan(0);
    expect(screen.getByText('= Utilidad operativa')).toBeInTheDocument();
    expect(screen.getByText('Sueldos y salarios')).toBeInTheDocument();
    expect(useExpenseSummary).toHaveBeenCalledWith(
        expect.objectContaining({ from: '2026-01-01', to: '2026-01-31', showNoe: 'false' }),
    );
    expect(screen.getByTestId('pie')).toBeInTheDocument();
    expect(screen.getByTestId('bars')).toBeInTheDocument();
});

test('registra un gasto con líneas desde el drawer y valida antes de guardar', async () => {
    createExpense.mockResolvedValue({ ...EXPENSE, id: 21, monto: 150, montoUsd: 150 });
    renderPage('gastos');
    expect(screen.getByText('Alquiler de marzo')).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Registrar gasto' }));
    expect(screen.getByText('Registrar gasto', { selector: '#exp-expense-title' })).toBeInTheDocument();

    userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Selecciona una categoría en cada línea.');
    expect(createExpense).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Monto de la línea 1'), { target: { value: '15000' } });
    expect(screen.getByLabelText('Monto de la línea 1')).toHaveValue('150,00');
    userEvent.click(screen.getByLabelText('Categoría de la línea 1'));
    userEvent.click(screen.getByText('Electricidad'));
    expect(await screen.findByText('Electricidad')).toBeInTheDocument();

    userEvent.click(screen.getByRole('button', { name: 'Guardar gasto' }));
    await waitFor(() =>
        expect(createExpense).toHaveBeenCalledWith(
            expect.objectContaining({
                moneda: 'USD',
                monto: '150.00',
                idProveedor: null,
                idRecurrencia: null,
                lineas: [{ idCategoria: 7, monto: '150.00' }],
            }),
        ),
    );
});

test('edita un gasto existente y lo anula con motivo', async () => {
    annulExpense.mockResolvedValue({
        ...EXPENSE,
        estado: 'anulado',
        motivoAnulacion: 'Se cargó dos veces',
        anuladoPor: { id: 'u-1', usuario: 'jorgerojas26' },
        fechaAnulacion: '2026-12-23T21:00:00.000Z',
    });
    renderPage('gastos');
    userEvent.click(screen.getByText('Alquiler de marzo'));
    expect(screen.getByText('Editar gasto', { selector: '#exp-expense-title' })).toBeInTheDocument();
    expect(screen.getByLabelText('Monto de la línea 1')).toHaveValue('120,00');

    userEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(screen.getByText('Anular gasto', { selector: '#exp-void-title' })).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Anular gasto' }));
    expect(await screen.findByText('Indica el motivo de la anulación.')).toBeInTheDocument();
    expect(annulExpense).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Se cargó dos veces' } });
    userEvent.click(screen.getByRole('button', { name: 'Anular gasto' }));
    await waitFor(() => expect(annulExpense).toHaveBeenCalledWith(11, 'Se cargó dos veces'));
    expect(await screen.findByText('Motivo de anulación')).toBeInTheDocument();
    expect(screen.getByText('Se cargó dos veces')).toBeInTheDocument();
    expect(screen.getByText('No cuenta en la utilidad ni en los totales del período.')).toBeInTheDocument();
    expect(screen.getByText(/Anulado por jorgerojas26 · 23 dic 2026/)).toBeInTheDocument();
});

test('la pestaña "Se repite cada mes" crea la recurrente y registra el gasto', async () => {
    createExpense.mockResolvedValue({
        ...EXPENSE,
        id: 22,
        recurrencia: { id: 9, nombre: 'Electricidad', diaDelMes: 22, desde: '2026-01-01', hasta: null, activa: true },
    });
    renderPage('gastos');
    userEvent.click(screen.getByRole('button', { name: 'Registrar gasto' }));
    expect(screen.getByRole('tab', { name: 'Gasto único' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByLabelText('Nombre')).not.toBeInTheDocument();

    userEvent.click(screen.getByRole('tab', { name: 'Se repite cada mes' }));
    expect(screen.getByText('Nueva recurrente', { selector: '#exp-expense-title' })).toBeInTheDocument();
    expect(screen.getByText('Se guarda la recurrente y se registra este gasto.')).toBeInTheDocument();
    expect(screen.getByLabelText('Se repite el día')).toHaveValue(Number(today().slice(8, 10)));
    expect(screen.getByLabelText('Hasta')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('Monto de la línea 1'), { target: { value: '12000' } });
    userEvent.click(screen.getByLabelText('Categoría de la línea 1'));
    userEvent.click(screen.getByText('Electricidad'));
    userEvent.click(screen.getByRole('button', { name: 'Guardar recurrente' }));

    await waitFor(() =>
        expect(createExpense).toHaveBeenCalledWith(
            expect.objectContaining({
                moneda: 'USD',
                monto: '120.00',
                recurrencia: { nombre: 'Electricidad', diaDelMes: Number(today().slice(8, 10)), hasta: null },
                lineas: [{ idCategoria: 7, monto: '120.00' }],
            }),
        ),
    );
});

test('un gasto recurrente muestra sus propiedades y abre la recurrente', () => {
    const template = {
        id: 5,
        nombre: 'Nómina mensual',
        proveedor: null,
        descripcion: null,
        moneda: 'USD',
        diaDelMes: 28,
        desde: '2026-01-01',
        hasta: null,
        activa: true,
        lineas: [{ idCategoria: 3, categoria: 'Sueldos y salarios', comportamiento: 'fijo', montoBase: 1000 }],
    };
    const recurringExpense = {
        ...EXPENSE,
        id: 12,
        descripcion: 'Nómina de marzo',
        recurrencia: { id: 5, nombre: 'Nómina mensual', diaDelMes: 28, desde: '2026-01-01', hasta: null, activa: true },
    };
    useExpenses.mockReturnValue({
        data: { data: [recurringExpense], total: 1, totalUsd: 120 },
        error: undefined,
        isValidating: false,
        mutate: jest.fn(),
    });
    useExpenseRecurrences.mockReturnValue({ data: { data: [template] }, error: undefined, mutate: jest.fn() });
    renderPage('gastos');
    userEvent.click(screen.getByText('Nómina de marzo'));
    expect(screen.getByText(/Se repite el día 28 · desde/)).toBeInTheDocument();
    userEvent.click(screen.getByRole('button', { name: 'Editar recurrente' }));
    expect(screen.getByText('Editar recurrente', { selector: '#exp-recurrence-title' })).toBeInTheDocument();
    expect(screen.getByLabelText('Nombre')).toHaveValue('Nómina mensual');
    expect(screen.getByRole('button', { name: 'IVA incluido' })).toBeInTheDocument();
});

test('una ocurrencia con fecha futura se marca como programada y se edita conservando la fecha', async () => {
    const future = new Date(`${today()}T00:00:00Z`);
    future.setUTCDate(future.getUTCDate() + 2);
    const futureDate = future.toISOString().slice(0, 10);
    const programmed = {
        ...EXPENSE,
        id: 15,
        fecha: futureDate,
        descripcion: 'Nómina de diciembre',
        recurrencia: { id: 5, nombre: 'Nómina mensual', diaDelMes: 28, desde: '2026-01-01', hasta: null, activa: true },
    };
    updateExpense.mockResolvedValue({ ...programmed, monto: 150, montoUsd: 150 });
    useExpenses.mockReturnValue({
        data: { data: [programmed], total: 1, totalUsd: 120 },
        error: undefined,
        isValidating: false,
        mutate: jest.fn(),
    });
    renderPage('gastos');
    expect(screen.getByText('Programado')).toBeInTheDocument();
    expect(screen.getByText('Recurrente')).toBeInTheDocument();
    userEvent.click(screen.getByText('Nómina de diciembre'));
    expect(screen.getByText('Editar gasto', { selector: '#exp-expense-title' })).toBeInTheDocument();
    expect(screen.getByLabelText('Fecha')).toHaveValue(futureDate);
    fireEvent.change(screen.getByLabelText('Monto de la línea 1'), { target: { value: '15000' } });
    userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() =>
        expect(updateExpense).toHaveBeenCalledWith(
            15,
            expect.objectContaining({ fecha: futureDate, monto: '150.00', idRecurrencia: 5 }),
        ),
    );
});

test('el botón Recurrentes muestra el conteo de activas y abre el modal', () => {
    useExpenseRecurrences.mockReturnValue({
        data: {
            data: [
                {
                    id: 5,
                    nombre: 'Nómina mensual',
                    proveedor: null,
                    descripcion: null,
                    moneda: 'USD',
                    diaDelMes: 28,
                    desde: '2026-01-01',
                    hasta: null,
                    activa: true,
                    lineas: [
                        { idCategoria: 3, categoria: 'Sueldos y salarios', comportamiento: 'fijo', montoBase: 1000 },
                    ],
                },
            ],
        },
        error: undefined,
        mutate: jest.fn(),
    });
    renderPage('gastos');
    const manage = screen.getByRole('button', { name: 'Administrar recurrentes' });
    expect(manage).toHaveTextContent('Recurrentes');
    expect(manage).toHaveTextContent('1');
    userEvent.click(manage);
    expect(screen.getByText('Gastos recurrentes', { selector: '#exp-manager-title' })).toBeInTheDocument();
    expect(screen.getByText('Nómina mensual')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pausar' })).toBeInTheDocument();
});

test('un usuario de solo lectura ve el detalle del gasto sin acciones de edición', () => {
    mockDenied = ['expenses.list.manage'];
    renderPage('gastos');
    expect(screen.queryByRole('button', { name: 'Registrar gasto' })).not.toBeInTheDocument();
    userEvent.click(screen.getByText('Alquiler de marzo'));
    expect(screen.getByText('Detalle del gasto', { selector: '#exp-expense-title' })).toBeInTheDocument();
    expect(screen.getAllByText('Alquiler de marzo').length).toBeGreaterThan(1);
    expect(screen.queryByRole('button', { name: 'Guardar cambios' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Anular' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duplicar' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeInTheDocument();
});
