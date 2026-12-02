import { DateTime } from 'luxon';
import { formatWeight } from 'utils/format';

const formatPrice = (value) => {
    if (value == null) return 'No disponible';
    const num = Number(value);
    if (Number.isNaN(num)) return '';
    return num.toFixed(2);
};

const formatStock = (value) => {
    if (value == null) return 'No disponible';
    const num = Number(value);
    if (Number.isNaN(num)) return '';
    return num.toFixed(2);
};

/**
 * Builds the inventory PDF. `config` comes from the print config dialog:
 * `{ columns: selected column definitions, orientation, currency }`.
 */
const pdfschema = (productList, { currency }, config = {}) => {
    // Column metadata for the PDF, keyed by accessor (order defines layout).
    const pdfColumns = [
        { accessor: 'IdProducto', label: 'ID', width: 'auto', render: (p) => String(p.IdProducto ?? '') },
        { accessor: 'Grupo', label: 'CATEGORÍA', width: 'auto', render: (p) => p.Grupo ?? '' },
        { accessor: 'Descripcion', label: 'PRODUCTO', width: '*', render: (p) => p.Descripcion ?? '' },
        { accessor: 'Proveedor', label: 'PROVEEDOR', width: 'auto', render: (p) => p.Proveedor ?? '' },
        {
            accessor: 'PrecioA',
            label: `PRECIO (${currency})`,
            width: 'auto',
            render: (p) => (p.PrecioA != null ? formatPrice(p.PrecioA) : ''),
        },
        { accessor: 'Peso', label: 'PESO', width: 'auto', render: (p) => formatWeight(p.Peso) },
        { accessor: 'Existencia', label: 'STOCK', width: 'auto', render: (p) => formatStock(p.Existencia) },
    ];

    const selectedAccessors = new Set((config?.columns || []).map((col) => col.accessor));
    const selected =
        selectedAccessors.size > 0 ? pdfColumns.filter((col) => selectedAccessors.has(col.accessor)) : pdfColumns;

    return {
        content: [
            { text: 'ALIMENTOS DM MARKET, C.A.', style: 'header' },
            {
                text: 'CALLE ILUSTRES PROCERES LOCAL NRO S/N SECTOR CENTRO ALTAGRACIA DE ORITUCO DE ORITUCO ZONA POSTAL 2320.',
                style: 'header',
            },
            { text: 'R.I.F.: J-41270446-0', style: 'header' },
            { text: `INVENTARIO — ${DateTime.local().toFormat('dd/MM/yyyy')}`, style: 'header' },
            {
                style: 'table',
                table: {
                    widths: selected.map((col) => col.width),
                    body: [
                        selected.map((col) => col.label),
                        ...productList.map((p) => selected.map((col) => col.render(p))),
                    ],
                },
            },
        ],
        styles: {
            header: {
                alignment: 'center',
            },
            table: {
                margin: [0, 20, 0, 0],
            },
        },

        pageMargins: 40,
        pageSize: 'LETTER',
        pageOrientation: config?.orientation || 'landscape',
    };
};

export default pdfschema;
