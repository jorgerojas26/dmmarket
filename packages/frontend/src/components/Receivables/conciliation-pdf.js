import { reportHeader } from 'branding/report';
import { bankOf, conciliationRows } from './conciliation-rows';
import { dateLabel, money } from './format';

const rangeLabel = (from, to) => (from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`);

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
                                style: scope === 'unverified' ? 'bandBad' : 'bandGood',
                            },
                        ],
                    ],
                },
                layout: {
                    hLineWidth: () => 0,
                    vLineWidth: () => 0,
                    fillColor: () => (scope === 'unverified' ? '#fbe9eb' : '#e6f6f0'),
                },
            },
            { text: `Conciliada el ${dateLabel(run.run.date)}`, style: 'meta' },
            ...run.statements.map((statement) => ({
                text: `${statement.bank} · ${rangeLabel(statement.from, statement.to)}`,
                style: 'file',
            })),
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
            bandGood: {
                alignment: 'center',
                bold: true,
                fontSize: 12,
                color: '#0b7a5a',
                margin: [0, 6, 0, 6],
            },
            bandBad: {
                alignment: 'center',
                bold: true,
                fontSize: 12,
                color: '#b02a37',
                margin: [0, 6, 0, 6],
            },
            meta: { alignment: 'center', fontSize: 8, margin: [0, 0, 0, 2] },
            file: { alignment: 'center', fontSize: 8, color: '#555555' },
            table: { fontSize: 8 },
        },
        pageMargins: 30,
        pageSize: 'LETTER',
        pageOrientation: 'landscape',
    };
}
