import { approveVerifiedPayments, uploadBankStatement } from 'api/receivables';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useConciliation } from 'hooks/useReceivables';
import { DateTime } from 'luxon';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, money, today } from './format';
import './Conciliation.css';

const outcomeLabels = {
    VERIFIED: { label: 'Cayó en el banco', tone: 'verified' },
    UNCONFIRMED: { label: 'Coincide el importe', tone: 'warning' },
    UNVERIFIED: { label: 'Sin respaldo', tone: 'unverified' },
    UNCOVERED: { label: 'Sin verificar', tone: 'uncovered' },
};

const referenceNotes = { ABSENT: 'El abono no tiene referencia', MISMATCH: 'La referencia no coincide' };

const approvalLabels = { PENDING: 'Pendiente', APPROVED: 'Aprobado' };

const uploadLabels = {
    importado: { label: 'Importado', tone: 'verified' },
    duplicado: { label: 'Ya estaba importado', tone: 'uncovered' },
    invalido: { label: 'No se importó', tone: 'unverified' },
    error: { label: 'No se pudo subir', tone: 'unverified' },
};

const amountText = (totals) =>
    (totals || [])
        .filter((total) => total.amount)
        .map((total) => money(total.amount, total.currency))
        .join(' · ');

const sumByCurrency = (values) => {
    const cents = new Map();
    for (const value of values) {
        if (!value.amount) continue;
        cents.set(value.currency, (cents.get(value.currency) || 0) + Math.round(Number(value.amount) * 100));
    }
    return [...cents].map(([currency, total]) => ({ currency, amount: (total / 100).toFixed(2) }));
};

const appliedTotals = (approved) =>
    sumByCurrency(approved.map((item) => ({ currency: item.currency, amount: item.applied })));

const ageLabel = (date) => {
    if (!date) return '';
    const days = Math.round(
        DateTime.fromISO(today(), { zone: 'America/Caracas' })
            .startOf('day')
            .diff(DateTime.fromISO(date, { zone: 'America/Caracas' }).startOf('day'), 'days').days,
    );
    if (days <= 0) return 'hoy';
    return days === 1 ? 'hace 1 día' : `hace ${days} días`;
};

const uploadDetail = (result) => {
    if (result.estado === 'importado') {
        const lines = result.lineas === 1 ? '1 crédito' : `${result.lineas} créditos`;
        const repeated = result.repetidas ? ` · ${result.repetidas} repetidos` : '';
        return `${lines}${repeated} · ${dateLabel(result.desde)} a ${dateLabel(result.hasta)}`;
    }
    if (result.estado === 'duplicado')
        return result.desde ? `Ya conciliado · ${dateLabel(result.desde)}` : 'El archivo ya estaba importado.';
    return result.mensaje || 'Revisa el archivo e inténtalo de nuevo.';
};

const emptyMessage = (summary, filter) => {
    if (filter === 'decision')
        return summary?.uncovered > 0
            ? 'No hay abonos que requieran decisión.'
            : 'Nada por conciliar. Todo lo registrado tiene respaldo en el banco.';
    if (filter === 'unsupported') return 'Ningún abono aprobado carece de respaldo.';
    return 'No hay abonos con este resultado.';
};

const coverageLabel = (data) => {
    const coverage = data?.coverage || [];
    if (!coverage.length) return 'Sin extractos importados';
    return coverage
        .map(({ moneda, ranges }) => {
            const symbol = moneda === 'BsS' ? 'Bs' : moneda;
            return `${symbol}: ${ranges.map((range) => `${dateLabel(range.from)} a ${dateLabel(range.to)}`).join(' · ')}`;
        })
        .join(' | ');
};

function Uploads({ results }) {
    if (!results?.length) return null;
    return (
        <ul className="cxc-conciliation-uploads" aria-live="polite">
            {results.map((result) => {
                const tone = uploadLabels[result.estado] || uploadLabels.error;
                return (
                    <li key={result.key} className="cxc-conciliation-upload">
                        <span className={`cxc-badge cxc-badge-${tone.tone}`}>{tone.label}</span>
                        <strong>{result.archivo}</strong>
                        <span className="cxc-muted">{uploadDetail(result)}</span>
                    </li>
                );
            })}
        </ul>
    );
}

function ConciliationModal({ mode = 'upload', onClose, onChanged }) {
    const { can, runPrivileged } = useAuth();
    const picker = useRef(null);
    const zone = useRef(null);
    const [step, setStep] = useState(mode === 'approve' ? 'result' : 'drop');
    const [uploads, setUploads] = useState(null);
    const [progress, setProgress] = useState(null);
    const [outcome, setOutcome] = useState(null);
    const [error, setError] = useState('');
    const list = useConciliation({ result: 'verified', limit: 200 });
    const summary = list.data?.summary;
    const rows = list.data?.data || [];
    const verified = rows.reduce((total, row) => total + Math.round(Number(row.amount || 0) * 100), 0);
    const clients = new Set(rows.map((row) => row.client.id)).size;
    const busy = step === 'processing' || step === 'approving';
    const send = async (files) => {
        if (!files.length || busy) return;
        setStep('processing');
        setUploads([]);
        setError('');
        const collected = [];
        for (const [index, file] of files.entries()) {
            setProgress({ current: index + 1, total: files.length, name: file.name });
            try {
                collected.push({ ...(await uploadBankStatement(file)), key: `${file.name}-${index}` });
            } catch (failure) {
                collected.push({
                    archivo: file.name,
                    estado: 'error',
                    mensaje: failure.message,
                    key: `${file.name}-${index}`,
                });
            }
            setUploads([...collected]);
        }
        setProgress(null);
        await list.mutate();
        setStep('result');
        onChanged();
    };

    const sendRef = useRef(send);
    sendRef.current = send;

    useEffect(() => {
        const node = zone.current;
        if (!node) return undefined;
        const over = (event) => event.preventDefault();
        const drop = (event) => {
            event.preventDefault();
            sendRef.current([...event.dataTransfer.files]);
        };
        node.addEventListener('dragover', over);
        node.addEventListener('drop', drop);
        return () => {
            node.removeEventListener('dragover', over);
            node.removeEventListener('drop', drop);
        };
    }, []);

    const approve = async () => {
        setStep('approving');
        setError('');
        try {
            const response = await runPrivileged(() => approveVerifiedPayments(rows.map((row) => row.id)));
            setOutcome(response);
            setStep('done');
            onChanged();
        } catch (failure) {
            setError(failure.message);
            setStep('result');
        }
    };

    const title =
        step === 'drop'
            ? 'Conciliar extracto bancario'
            : step === 'processing'
              ? 'Conciliando…'
              : step === 'done'
                ? `${outcome.approved.length} ${outcome.approved.length === 1 ? 'abono aprobado' : 'abonos aprobados'}`
                : 'Resultado de la conciliación';

    return (
        <Modal show onHide={busy ? undefined : onClose} centered className="cxc-modal cxc-conciliation-modal">
            <Modal.Header closeButton={!busy} closeLabel="Cerrar conciliación">
                <Modal.Title>{title}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {step === 'drop' && (
                    <div className="cxc-conciliation-drop" ref={zone}>
                        <p>Arrastra el extracto que descargaste del banco</p>
                        <Button variant="primary" onClick={() => picker.current?.click()}>
                            Seleccionar archivos
                        </Button>
                        <p className="cxc-muted">
                            .xlsx, .xls o .csv · hasta 2 MB cada uno · puedes seleccionar varios
                        </p>
                    </div>
                )}

                {step === 'processing' && (
                    <div className="cxc-conciliation-working" role="status">
                        <Spinner animation="border" />
                        <p>Conciliando los abonos con el extracto…</p>
                        {progress && (
                            <p className="cxc-muted">
                                {progress.current} de {progress.total} · {progress.name}
                            </p>
                        )}
                    </div>
                )}

                {step !== 'drop' && step !== 'processing' && <Uploads results={uploads} />}

                {step === 'result' && (
                    <>
                        {list.error ? (
                            <Alert variant="danger" role="alert">
                                {list.error.message}
                            </Alert>
                        ) : !list.data ? (
                            <div className="cxc-conciliation-working" role="status">
                                <Spinner animation="border" size="sm" />
                                <p>Calculando el resultado…</p>
                            </div>
                        ) : (
                            <>
                                <dl className="cxc-conciliation-result">
                                    <div className={summary.verified ? 'cxc-conciliation-hit' : ''}>
                                        <dt>Verificados por referencia</dt>
                                        <dd>{summary.verified}</dd>
                                    </div>
                                    <div>
                                        <dt>Solo coincide el importe</dt>
                                        <dd>{summary.unconfirmed}</dd>
                                    </div>
                                    <div>
                                        <dt>Sin respaldo</dt>
                                        <dd>{summary.unverified}</dd>
                                    </div>
                                    <div>
                                        <dt>Sin extracto</dt>
                                        <dd>{summary.uncovered}</dd>
                                    </div>
                                </dl>

                                {summary.verified > 0 ? (
                                    <>
                                        <p className="cxc-conciliation-verdict">
                                            {summary.verified}{' '}
                                            {summary.verified === 1 ? 'abono tiene' : 'abonos tienen'} el respaldo del
                                            banco
                                            {can('amounts') && verified
                                                ? ` por ${money((verified / 100).toFixed(2), rows[0].currency)}`
                                                : ''}
                                            . Al aprobarlos se aplican a la deuda de {clients}{' '}
                                            {clients === 1 ? 'cliente' : 'clientes'}.
                                        </p>
                                        <div className="table-container cxc-conciliation-summary">
                                            <table className="data-table">
                                                <thead>
                                                    <tr>
                                                        <th>Cliente</th>
                                                        <th>Fecha</th>
                                                        {can('amounts') && <th>Importe</th>}
                                                        <th>Respaldo del banco</th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    {rows.map((row) => (
                                                        <tr key={row.id}>
                                                            <td className="cxc-conciliation-client">
                                                                {row.client.name}
                                                            </td>
                                                            <td className="cxc-conciliation-when">
                                                                {dateLabel(row.date)}
                                                            </td>
                                                            {can('amounts') && (
                                                                <td className="cxc-numeric">
                                                                    {money(row.amount, row.currency)}
                                                                </td>
                                                            )}
                                                            <td>{row.evidence?.reference || '—'}</td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            </table>
                                        </div>
                                        <p className="cxc-muted">
                                            No se puede deshacer. Un error se corrige anulando el abono, que conserva su
                                            historial.
                                        </p>
                                    </>
                                ) : (
                                    <p className="cxc-conciliation-verdict">
                                        Este extracto no respalda ningún abono pendiente. Revisa los que coinciden solo
                                        en importe y los que no tienen respaldo antes de decidir.
                                    </p>
                                )}
                            </>
                        )}
                        {error && (
                            <Alert variant="danger" role="alert">
                                {error}
                            </Alert>
                        )}
                    </>
                )}

                {step === 'done' && (
                    <>
                        <p className="cxc-conciliation-verdict">
                            {outcome.approved.length
                                ? `Aplicado ${amountText(appliedTotals(outcome.approved)) || 'el importe'} a la deuda de los clientes.`
                                : 'No se aprobó ningún abono.'}
                        </p>
                        {outcome.skipped.length > 0 && (
                            <p className="cxc-muted">
                                {outcome.skipped.length} ya {outcome.skipped.length === 1 ? 'estaba' : 'estaban'}{' '}
                                {outcome.skipped.length === 1 ? 'decidido' : 'decididos'}.
                            </p>
                        )}
                        {outcome.failed.length > 0 && (
                            <ul className="cxc-conciliation-failures">
                                {outcome.failed.map((item) => (
                                    <li key={item.id}>
                                        <strong>{item.client || item.id.slice(0, 8)}</strong>
                                        <span className="cxc-muted"> {item.message}</span>
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}
            </Modal.Body>
            <Modal.Footer>
                <input
                    ref={picker}
                    type="file"
                    multiple
                    accept=".xlsx,.xls,.csv"
                    className="cxc-conciliation-file"
                    onChange={(event) => {
                        send([...event.target.files]);
                        event.target.value = '';
                    }}
                />
                {step === 'drop' ? (
                    <Button variant="outline-secondary" onClick={onClose}>
                        Cancelar
                    </Button>
                ) : step === 'processing' || step === 'approving' ? (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> {step === 'processing' ? 'Leyendo…' : 'Aprobando…'}
                    </span>
                ) : step === 'result' ? (
                    <>
                        <Button variant="outline-secondary" onClick={onClose}>
                            Cerrar
                        </Button>
                        {summary?.verified > 0 && (
                            <Button
                                variant="primary"
                                disabled={!can('receivables.review') || list.isValidating}
                                onClick={approve}
                            >
                                Aprobar {summary.verified}
                            </Button>
                        )}
                    </>
                ) : (
                    <Button variant="primary" onClick={onClose}>
                        Cerrar
                    </Button>
                )}
            </Modal.Footer>
        </Modal>
    );
}

export default function Conciliation({ filter = 'decision', page = 1, onPage = () => {}, onFilter = () => {} }) {
    const { can } = useAuth();
    const [modal, setModal] = useState(null);
    const report = useConciliation({ result: filter, page, limit: 30 });
    const data = report.data;
    const rows = data?.data || [];
    const summary = data?.summary;
    const pages = Math.ceil((data?.total || 0) / 30);
    const amounts = can('amounts');
    const missingSchema = report.error?.code === 'CXC_SCHEMA_UNAVAILABLE';
    const canReconcile = can('receivables.reconcile') && !missingSchema;
    const canApprove = can('receivables.review');
    const last = data?.statements?.[0];
    const empty = Boolean(data) && filter === 'decision' && rows.length === 0 && !data.deposits?.count && !report.error;
    return (
        <div
            className="cxc-conciliation"
            role="tabpanel"
            id="cxc-conciliation-panel"
            aria-labelledby="cxc-view-conciliation"
        >
            {empty ? (
                <div className="cxc-conciliation-empty">
                    <div className="cxc-conciliation-empty-icon" aria-hidden="true">
                        <svg
                            width="44"
                            height="44"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <title>Conciliar extracto bancario</title>
                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                            <path d="M14 2v6h6" />
                            <path d="M12 18v-6" />
                            <path d="m9.5 14.5 2.5-2.5 2.5 2.5" />
                        </svg>
                    </div>
                    <Button
                        variant="primary"
                        className="cxc-conciliation-cta"
                        disabled={!canReconcile}
                        title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                        onClick={() => setModal('upload')}
                    >
                        Conciliar extracto
                    </Button>
                </div>
            ) : (
                <div className="cxc-conciliation-toolbar">
                    <Button
                        variant="primary"
                        className="cxc-conciliation-cta"
                        disabled={!canReconcile}
                        title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                        onClick={() => setModal('upload')}
                    >
                        <svg
                            width="18"
                            height="18"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <path d="M12 16V4" />
                            <path d="m7 9 5-5 5 5" />
                            <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
                        </svg>
                        Conciliar extracto
                    </Button>
                    {last && (
                        <p className="cxc-muted cxc-conciliation-last">
                            Último extracto: {dateLabel(last.desde)} a {dateLabel(last.hasta)} · {last.banco}
                        </p>
                    )}
                    {last && (
                        <p className="cxc-muted cxc-conciliation-last">
                            Cobertura: {coverageLabel(data)}
                            {summary?.oldest?.unverified &&
                                ` · sin respaldo desde ${ageLabel(summary.oldest.unverified)}`}
                        </p>
                    )}
                </div>
            )}

            {report.error && (
                <Alert variant="danger" role="alert">
                    {missingSchema
                        ? 'La conciliación bancaria necesita que se apliquen las migraciones pendientes de la base de datos. Reinicia el servicio con bun run dev y vuelve a intentarlo.'
                        : report.error.message}
                    <Button variant="link" size="sm" onClick={() => report.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}

            {summary && summary.verified > 0 && (
                <div className="cxc-conciliation-resume">
                    <span className="cxc-badge cxc-badge-verified">{summary.verified}</span>
                    <span>
                        {summary.verified === 1 ? 'abono verificado' : 'abonos verificados'}
                        {amounts && summary.verifiedTotals.length ? ` · ${amountText(summary.verifiedTotals)}` : ''}
                    </span>
                    <Button size="sm" disabled={!canApprove || !canReconcile} onClick={() => setModal('approve')}>
                        Aprobar
                    </Button>
                </div>
            )}

            {summary && summary.unsupported > 0 && (
                <button type="button" className="cxc-conciliation-alert" onClick={() => onFilter('unsupported')}>
                    <span className="cxc-badge cxc-badge-unverified">{summary.unsupported}</span>
                    {summary.unsupported === 1
                        ? 'abono aprobado que el banco no respalda'
                        : 'abonos aprobados que el banco no respalda'}
                </button>
            )}

            {!data && !report.error ? (
                <div className="cxc-loading" role="status">
                    <Spinner animation="border" size="sm" /> Cargando conciliación…
                </div>
            ) : rows.length === 0 ? (
                data?.statements?.length && <p className="cxc-empty">{emptyMessage(summary, filter)}</p>
            ) : (
                <div className="table-container cxc-conciliation-list">
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Cliente</th>
                                <th>Fecha</th>
                                {amounts && <th>Importe</th>}
                                <th>Referencia</th>
                                <th>Abono</th>
                                <th>Resultado</th>
                                <th>Evidencia del banco</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const outcome = outcomeLabels[row.result];
                                return (
                                    <tr key={row.id}>
                                        <td>
                                            <span className="cxc-conciliation-client">{row.client.name}</span>
                                            <small className="cxc-muted">{row.bank || row.methodName}</small>
                                        </td>
                                        <td className="cxc-conciliation-when">{dateLabel(row.date)}</td>
                                        {amounts && <td className="cxc-numeric">{money(row.amount, row.currency)}</td>}
                                        <td>{row.reference || '—'}</td>
                                        <td>
                                            <span
                                                className={`cxc-badge${row.approval === 'PENDING' ? ' cxc-badge-pending' : ' cxc-badge-approved'}`}
                                            >
                                                {approvalLabels[row.approval]}
                                            </span>
                                        </td>
                                        <td>
                                            <span className={`cxc-badge cxc-badge-${outcome.tone}`}>
                                                {outcome.label}
                                            </span>
                                            {referenceNotes[row.referenceMatch] && (
                                                <small className="cxc-muted">
                                                    {referenceNotes[row.referenceMatch]}
                                                </small>
                                            )}
                                        </td>
                                        <td className="cxc-conciliation-evidence">
                                            {row.evidence ? (
                                                <>
                                                    <span>{dateLabel(row.evidence.date)}</span>
                                                    <small className="cxc-muted">
                                                        {row.evidence.reference || 'sin referencia'}
                                                    </small>
                                                    {row.evidence.description && (
                                                        <small className="cxc-muted">{row.evidence.description}</small>
                                                    )}
                                                </>
                                            ) : (
                                                '—'
                                            )}
                                            {row.referenceFound && (
                                                <small className="cxc-conciliation-reference-found">
                                                    La referencia está en el extracto
                                                    {amounts
                                                        ? ` por ${money(row.referenceFound.amount, row.referenceFound.currency)}`
                                                        : ' con otro importe'}
                                                </small>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {pages > 1 && (
                <div className="cxc-pager">
                    <span className="cxc-muted">
                        {data.total} abonos · página {page} de {pages}
                    </span>
                    <div>
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={page <= 1}
                            onClick={() => onPage(page - 1)}
                        >
                            Anterior
                        </Button>
                        <Button
                            size="sm"
                            variant="outline-secondary"
                            disabled={page >= pages}
                            onClick={() => onPage(page + 1)}
                        >
                            Siguiente
                        </Button>
                    </div>
                </div>
            )}

            {data?.deposits?.count > 0 && (
                <details className="cxc-panel cxc-conciliation-deposits">
                    <summary>
                        Depósitos sin abono registrado
                        <span className="cxc-badge cxc-badge-warning">{data.deposits.count}</span>
                    </summary>
                    <p className="cxc-muted">
                        Créditos del extracto que no coinciden con ningún abono. Revisa si falta registrar un cobro.
                    </p>
                    <div className="table-container">
                        <table className="data-table">
                            <thead>
                                <tr>
                                    <th>Fecha</th>
                                    <th>Referencia</th>
                                    <th>Descripción</th>
                                    {amounts && <th>Importe</th>}
                                </tr>
                            </thead>
                            <tbody>
                                {data.deposits.data.map((deposit) => (
                                    <tr key={`${deposit.date}-${deposit.reference}-${deposit.amount}`}>
                                        <td className="cxc-conciliation-when">{dateLabel(deposit.date)}</td>
                                        <td>{deposit.reference || '—'}</td>
                                        <td>{deposit.description || '—'}</td>
                                        {amounts && (
                                            <td className="cxc-numeric">{money(deposit.amount, deposit.currency)}</td>
                                        )}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    {data.deposits.count > data.deposits.data.length && (
                        <p className="cxc-muted">
                            Se muestran {data.deposits.data.length} de {data.deposits.count} depósitos sin abono.
                        </p>
                    )}
                </details>
            )}

            {modal && (
                <ConciliationModal
                    mode={modal}
                    onClose={() => {
                        setModal(null);
                        onPage(1);
                        report.mutate();
                    }}
                    onChanged={() => report.mutate()}
                />
            )}
        </div>
    );
}
