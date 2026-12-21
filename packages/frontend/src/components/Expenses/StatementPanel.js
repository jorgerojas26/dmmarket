import PanelHelpTitle from 'components/Dashboard/PanelHelpTitle';
import { formatCurrency, formatPercent } from 'utils/format';

const share = (value, total) => (Number(total) > 0 ? formatPercent((Number(value) / Number(total)) * 100) : '—');

function StatementRow({ label, value, total, tone = '', level = 0, muted = false }) {
    return (
        <div
            className={`exp-statement-row${tone ? ` exp-statement-${tone}` : ''}${level ? ' exp-statement-indent' : ''}${muted ? ' exp-statement-muted' : ''}`}
        >
            <span className="exp-statement-label">{label}</span>
            <span className="exp-statement-value">{formatCurrency(value)}</span>
            <span className="exp-statement-share">{share(value, total)}</span>
        </div>
    );
}

export default function StatementPanel({ ventas, gastos, indicadores }) {
    const totalVentas = Number(ventas.total);
    const operating = gastos.grupos.filter((group) => group.operativo);
    const others = gastos.grupos.filter((group) => !group.operativo);
    const operatingTotal = operating.reduce((sum, group) => sum + Number(group.total), 0);
    const othersTotal = others.reduce((sum, group) => sum + Number(group.total), 0);
    return (
        <div className="dashboard-panel exp-statement">
            <div className="dashboard-panel-header">
                <PanelHelpTitle
                    title="Estado de resultados"
                    help={{
                        que: 'Resume el período: lo que vendiste, lo que costó la mercancía, los gastos y lo que queda de utilidad.',
                        leer: 'Ventas menos costo da la utilidad bruta. A esa utilidad se le restan los gastos operativos y los financieros para llegar a la utilidad neta.',
                        servir: 'Ver de dónde sale (o se pierde) la ganancia del período.',
                        accion: 'Si la utilidad neta baja, mira qué grupo creció: el detalle por categoría te dice cuál.',
                    }}
                />
            </div>
            <div className="exp-statement-body">
                <div className="exp-statement-row exp-statement-head">
                    <span className="exp-statement-label">Concepto</span>
                    <span className="exp-statement-value">Monto</span>
                    <span className="exp-statement-share">% ventas</span>
                </div>
                <StatementRow label="Ventas" value={ventas.total} total={totalVentas} />
                <StatementRow label="− Costo de ventas" value={ventas.costo} total={totalVentas} />
                <StatementRow label="= Utilidad bruta" value={ventas.utilidadBruta} total={totalVentas} tone="total" />
                <StatementRow label="− Gastos operativos" value={operatingTotal} total={totalVentas} />
                {operating.map((group) => (
                    <StatementRow
                        key={group.key}
                        label={group.nombre}
                        value={group.total}
                        total={totalVentas}
                        level={1}
                        muted={Number(group.total) === 0}
                    />
                ))}
                <StatementRow
                    label="= Utilidad operativa"
                    value={indicadores.utilidadOperativa}
                    total={totalVentas}
                    tone="total"
                />
                <StatementRow label="− Financieros y otros" value={othersTotal} total={totalVentas} />
                {others.map((group) => (
                    <StatementRow
                        key={group.key}
                        label={group.nombre}
                        value={group.total}
                        total={totalVentas}
                        level={1}
                        muted={Number(group.total) === 0}
                    />
                ))}
                <StatementRow
                    label="= Utilidad neta"
                    value={indicadores.utilidadNeta}
                    total={totalVentas}
                    tone={Number(indicadores.utilidadNeta) < 0 ? 'result exp-statement-negative' : 'result'}
                />
            </div>
        </div>
    );
}
