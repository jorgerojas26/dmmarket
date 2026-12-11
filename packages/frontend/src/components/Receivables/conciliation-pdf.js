import { reportHeader } from 'branding/report';
import { bankOf, conciliationRows } from './conciliation-rows';
import { dateLabel, money } from './format';

export default function conciliationPdf(run, scope, { amounts }) {
    const rows = conciliationRows(run).filter((row) =>
        scope === 'unverified' ? row.result !== 'VERIFIED' : row.result === 'VERIFIED',
    );
    const abono = amounts ? 4 : 3;
    const extracto = amounts ? 3 : 2;
    const body = [
        [
            { text: 'ABONO REGISTRADO', colSpan: abono, alignment: 'center', bold: true },
            {},
            {},
            ...(amounts ? [{}] : []),
            { text: 'EN EL EXTRACTO', colSpan: extracto, alignment: 'center', bold: true },
            ...(amounts ? [{}, {}] : [{}]),
        ],
        [
            'FECHA',
            'CLIENTE',
            'REFERENCIA',
            ...(amounts ? ['IMPORTE'] : []),
            'FECHA',
            'REFERENCIA',
            ...(amounts ? ['IMPORTE'] : []),
        ],
        ...rows.map((row) => {
            const bank = bankOf(row);
            return [
                dateLabel(row.date),
                row.client.name,
                row.reference || '—',
                ...(amounts ? [money(row.amount, row.currency)] : []),
                bank ? dateLabel(bank.date) : '—',
                bank?.reference || '—',
                ...(amounts ? [bank ? money(bank.amount, bank.currency) : '—'] : []),
            ];
        }),
    ];

    return {
        content: [
            ...reportHeader(),
            { text: 'Conciliación bancaria', style: 'title' },
            {
                margin: [0, 6, 0, 12],
                table: {
                    widths: ['*'],
                    body: [
                        [
                            {
                                text: `${scope === 'unverified' ? 'SIN RESPALDO' : 'CONFIRMADOS'} · ${rows.length} ${rows.length === 1 ? 'ABONO' : 'ABONOS'}`,
                                style: 'band',
                            },
                        ],
                    ],
                },
                layout: {
                    hLineWidth: () => 1.2,
                    hLineColor: () => '#111111',
                    vLineWidth: () => 0,
                },
            },
            { text: `Conciliada el ${dateLabel(run.run.date)}`, style: 'meta' },
            {
                style: 'table',
                margin: [0, 10, 0, 0],
                table: {
                    headerRows: 2,
                    widths: [58, '*', 'auto', ...(amounts ? ['auto'] : []), 58, 'auto', ...(amounts ? ['auto'] : [])],
                    body,
                },
                layout: 'lightHorizontalLines',
            },
        ],
        styles: {
            header: { alignment: 'center', fontSize: 9 },
            title: { alignment: 'center', fontSize: 14, bold: true, margin: [0, 5, 0, 3] },
            band: {
                alignment: 'center',
                bold: true,
                fontSize: 12,
                color: '#111111',
                margin: [0, 7, 0, 7],
            },
            meta: { alignment: 'center', fontSize: 8, margin: [0, 0, 0, 2] },
            table: { fontSize: 8 },
        },
        pageMargins: 30,
        pageSize: 'LETTER',
        pageOrientation: 'landscape',
    };
}
