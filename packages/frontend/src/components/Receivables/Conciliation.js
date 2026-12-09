import { approveVerifiedPayments, uploadBankStatement } from 'api/receivables';
import { useAuth } from 'auth/context';
import Modal from 'components/Modal';
import { useConciliationRun, useConciliationRuns } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Spinner from 'react-bootstrap/Spinner';
import { dateLabel, dateTimeLabel, money } from './format';
import './Conciliation.css';

const outcomeLabels = {
    UNCONFIRMED: { label: 'Coincide el importe', tone: 'warning' },
    UNVERIFIED: { label: 'Sin respaldo', tone: 'unverified' },
};

const referenceNotes = { ABSENT: 'sin referencia', MISMATCH: 'otra referencia' };

const uploadLabels = {
    importado: { label: 'Importado', tone: 'verified' },
    duplicado: { label: 'Ya estaba importado', tone: 'uncovered' },
    invalido: { label: 'No se importó', tone: 'unverified' },
    error: { label: 'No se pudo subir', tone: 'unverified' },
};

const amountText = (values) =>
    (values || [])
        .filter((value) => value.amount)
        .map((value) => money(value.amount, value.currency))
        .join(' · ');

const sumByCurrency = (values) => {
    const cents = new Map();
    for (const value of values) {
        if (!value.amount) continue;
        cents.set(value.currency, (cents.get(value.currency) || 0) + Math.round(Number(value.amount) * 100));
    }
    return [...cents].map(([currency, total]) => ({ currency, amount: (total / 100).toFixed(2) }));
};

const rangeLabel = (from, to) => {
    if (!from || !to) return '—';
    return from === to ? dateLabel(from) : `${dateLabel(from)} a ${dateLabel(to)}`;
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

function RunSummary({ run, onApproved }) {
    const { can, runPrivileged } = useAuth();
    const [busy, setBusy] = useState(false);
    const [outcome, setOutcome] = useState(null);
    const [error, setError] = useState('');
    const { run: header, statements, summary, verified, exceptions, deposits, approvals } = run;
    const pending = verified.filter((row) => row.approval === 'PENDING');
    const applied = sumByCurrency(approvals.map((item) => ({ currency: item.currency, amount: item.applied })));

    return (
        <>
            <ul className="cxc-conciliation-files">
                {statements.map((statement) => (
                    <li key={statement.id}>
                        <strong>{statement.file}</strong>
                        <span className="cxc-muted">
                            {dateLabel(statement.from)} a {dateLabel(statement.to)} · {statement.bank}
                        </span>
                    </li>
                ))}
            </ul>

            {outcome && (
                <Alert variant="success" role="status" className="cxc-conciliation-notice">
                    {outcome.approved.length} {outcome.approved.length === 1 ? 'abono aprobado' : 'abonos aprobados'}
                    {applied.length ? ` · ${amountText(applied)} aplicados` : ''}
                    {outcome.failed.length ? ` · ${outcome.failed.length} sin aprobar` : ''}
                </Alert>
            )}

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
                    <dt>Depósitos sin abono</dt>
                    <dd>{deposits.count}</dd>
                </div>
            </dl>

            {pending.length > 0 ? (
                <>
                    <p className="cxc-conciliation-verdict">
                        {pending.length} {pending.length === 1 ? 'abono tiene' : 'abonos tienen'} el respaldo del banco
                        y siguen pendientes de aprobación.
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
                                {pending.map((row) => (
                                    <tr key={row.id}>
                                        <td className="cxc-conciliation-client">{row.client.name}</td>
                                        <td className="cxc-conciliation-when">{dateLabel(row.date)}</td>
                                        {can('amounts') && (
                                            <td className="cxc-numeric">{money(row.amount, row.currency)}</td>
                                        )}
                                        <td>{row.evidence?.reference || '—'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <p className="cxc-muted">
                        No se puede deshacer. Un error se corrige anulando el abono, que conserva su historial.
                    </p>
                </>
            ) : (
                <p className="cxc-conciliation-verdict">
                    {approvals.length
                        ? 'Los abonos que respaldaba este extracto ya están aprobados.'
                        : 'Este extracto no respalda ningún abono pendiente.'}
                </p>
            )}

            {approvals.length > 0 && (
                <div className="cxc-conciliation-approved">
                    <p className="cxc-muted">
                        {approvals.length} {approvals.length === 1 ? 'aprobado' : 'aprobados'} en esta conciliación
                        {applied.length ? ` · ${amountText(applied)}` : ''}
                    </p>
                    <ul>
                        {approvals.map((item) => (
                            <li key={item.id}>
                                <span>{item.clientName || 'Cliente'}</span>
                                {can('amounts') && (
                                    <span className="cxc-muted">{money(item.amount, item.currency)}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            {exceptions.length > 0 && (
                <details className="cxc-conciliation-details">
                    <summary>Requieren revisión ({summary.unconfirmed + summary.unverified})</summary>
                    <ul>
                        {exceptions.map((row) => (
                            <li key={row.id}>
                                <span>{row.client.name}</span>
                                {can('amounts') && <span className="cxc-muted">{money(row.amount, row.currency)}</span>}
                                <span className={`cxc-badge cxc-badge-${outcomeLabels[row.result].tone}`}>
                                    {outcomeLabels[row.result].label}
                                </span>
                                {row.referenceMatch && (
                                    <span className="cxc-muted">{referenceNotes[row.referenceMatch]}</span>
                                )}
                                {row.referenceFound && (
                                    <span className="cxc-conciliation-reference-found">
                                        La referencia está en el extracto
                                        {can('amounts')
                                            ? ` por ${money(row.referenceFound.amount, row.referenceFound.currency)}`
                                            : ' con otro importe'}
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                </details>
            )}

            {deposits.count > 0 && (
                <details className="cxc-conciliation-details">
                    <summary>Depósitos sin abono registrado ({deposits.count})</summary>
                    <ul>
                        {deposits.data.map((deposit) => (
                            <li key={`${deposit.date}-${deposit.reference}-${deposit.amount}`}>
                                <span>{dateLabel(deposit.date)}</span>
                                <span className="cxc-muted">{deposit.reference || 'sin referencia'}</span>
                                {can('amounts') && (
                                    <span className="cxc-muted">{money(deposit.amount, deposit.currency)}</span>
                                )}
                            </li>
                        ))}
                    </ul>
                </details>
            )}

            {error && (
                <Alert variant="danger" role="alert">
                    {error}
                </Alert>
            )}

            {pending.length > 0 && !can('receivables.review') && (
                <p className="cxc-muted">Tu cuenta puede consultar la conciliación, pero no aprobar abonos.</p>
            )}

            {pending.length > 0 && (
                <div className="cxc-conciliation-approve">
                    <Button
                        variant="primary"
                        disabled={busy || !can('receivables.review')}
                        onClick={async () => {
                            setBusy(true);
                            setError('');
                            try {
                                const response = await runPrivileged(() =>
                                    approveVerifiedPayments(
                                        pending.map((row) => row.id),
                                        header.id,
                                    ),
                                );
                                setOutcome(response);
                                await onApproved();
                            } catch (failure) {
                                setError(failure.message);
                            } finally {
                                setBusy(false);
                            }
                        }}
                    >
                        {busy ? 'Aprobando…' : `Aprobar ${pending.length}`}
                    </Button>
                </div>
            )}
        </>
    );
}

function ConciliationModal({ initialRun = null, onClose, onChanged }) {
    const picker = useRef(null);
    const zone = useRef(null);
    const [run, setRun] = useState(initialRun);
    const [step, setStep] = useState(initialRun ? 'view' : 'drop');
    const [uploads, setUploads] = useState(null);
    const [progress, setProgress] = useState(null);
    const detail = useConciliationRun(run);
    const busy = step === 'processing';
    const data = detail.data || null;
    const send = async (files) => {
        if (!files.length || busy) return;
        setStep('processing');
        setUploads([]);
        const collected = [];
        let created = null;
        for (const [index, file] of files.entries()) {
            setProgress({ current: index + 1, total: files.length, name: file.name });
            try {
                const result = await uploadBankStatement(file, created);
                created = created || result.run || null;
                collected.push({ ...result, key: `${file.name}-${index}` });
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
        onChanged();
        if (created) setRun(created);
        setStep('view');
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

    const title =
        step === 'drop'
            ? 'Conciliar extracto bancario'
            : step === 'processing'
              ? 'Conciliando…'
              : data
                ? `Conciliación · ${rangeLabel(data.run.from, data.run.to)}`
                : 'Conciliación';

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

                {step === 'view' && !run && (
                    <p className="cxc-conciliation-verdict">
                        {uploads?.length && uploads.every((item) => item.estado === 'duplicado')
                            ? 'Los archivos ya estaban importados, así que no se creó una conciliación nueva.'
                            : 'No se pudo importar ningún archivo, así que no hay conciliación que mostrar.'}
                    </p>
                )}

                {step === 'view' &&
                    run &&
                    (detail.error ? (
                        <Alert variant="danger" role="alert">
                            {detail.error.message}
                        </Alert>
                    ) : !data ? (
                        <div className="cxc-conciliation-working" role="status">
                            <Spinner animation="border" size="sm" />
                            <p>Calculando el resultado…</p>
                        </div>
                    ) : (
                        <RunSummary
                            run={data}
                            onApproved={async () => {
                                await detail.mutate();
                                onChanged();
                            }}
                        />
                    ))}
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
                {step === 'processing' ? (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Leyendo…
                    </span>
                ) : (
                    <Button variant={step === 'drop' ? 'outline-secondary' : 'primary'} onClick={onClose}>
                        {step === 'drop' ? 'Cancelar' : 'Cerrar'}
                    </Button>
                )}
            </Modal.Footer>
        </Modal>
    );
}

export default function Conciliation() {
    const { can } = useAuth();
    const [page, setPage] = useState(1);
    const [modal, setModal] = useState(null);
    const runs = useConciliationRuns({ page, limit: 20 });
    const data = runs.data;
    const rows = data?.data || [];
    const pages = Math.ceil((data?.total || 0) / 20);
    const amounts = can('amounts');
    const missingSchema = runs.error?.code === 'CXC_SCHEMA_UNAVAILABLE';
    const canReconcile = can('receivables.reconcile') && !missingSchema;
    const empty = Boolean(data) && rows.length === 0 && !runs.error;

    return (
        <div
            className="cxc-conciliation"
            role="tabpanel"
            id="cxc-conciliation-panel"
            aria-labelledby="cxc-view-conciliation"
        >
            {runs.error && (
                <Alert variant="danger" role="alert">
                    {missingSchema
                        ? 'La conciliación bancaria necesita que se apliquen las migraciones pendientes de la base de datos. Reinicia el servicio con bun run dev y vuelve a intentarlo.'
                        : runs.error.message}
                    <Button variant="link" size="sm" onClick={() => runs.mutate()}>
                        Reintentar
                    </Button>
                </Alert>
            )}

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
                        onClick={() => setModal({ initialRun: null })}
                    >
                        Conciliar extracto
                    </Button>
                </div>
            ) : (
                <>
                    <div className="cxc-conciliation-toolbar">
                        <Button
                            variant="primary"
                            className="cxc-conciliation-cta"
                            disabled={!canReconcile}
                            title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                            onClick={() => setModal({ initialRun: null })}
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
                    </div>

                    {!data && !runs.error ? (
                        <div className="cxc-loading" role="status">
                            <Spinner animation="border" size="sm" /> Cargando conciliaciones…
                        </div>
                    ) : (
                        <div className="table-container cxc-conciliation-runs">
                            <table className="data-table">
                                <thead>
                                    <tr>
                                        <th>Fecha</th>
                                        <th>Archivos</th>
                                        <th>Período</th>
                                        <th>Verificados</th>
                                        <th>Aprobados</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.map((run) => (
                                        <tr
                                            key={run.id}
                                            className="table-row-clickable"
                                            onClick={() => setModal({ initialRun: run.id })}
                                        >
                                            <td>{dateTimeLabel(run.date)}</td>
                                            <td>
                                                {run.files}
                                                {run.duplicates ? (
                                                    <small className="cxc-muted"> +{run.duplicates} repetidos</small>
                                                ) : null}
                                            </td>
                                            <td className="cxc-conciliation-when">{rangeLabel(run.from, run.to)}</td>
                                            <td>
                                                <span
                                                    className={`cxc-badge cxc-badge-${run.verified ? 'verified' : 'uncovered'}`}
                                                >
                                                    {run.verified ?? 0}
                                                </span>
                                            </td>
                                            <td>
                                                {run.approved}
                                                {amounts && run.applied ? (
                                                    <small className="cxc-muted"> · {money(run.applied)}</small>
                                                ) : null}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}

                    {pages > 1 && (
                        <div className="cxc-pager">
                            <span className="cxc-muted">
                                {data.total} conciliaciones · página {page} de {pages}
                            </span>
                            <div>
                                <Button
                                    size="sm"
                                    variant="outline-secondary"
                                    disabled={page <= 1}
                                    onClick={() => setPage(page - 1)}
                                >
                                    Anterior
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline-secondary"
                                    disabled={page >= pages}
                                    onClick={() => setPage(page + 1)}
                                >
                                    Siguiente
                                </Button>
                            </div>
                        </div>
                    )}
                </>
            )}

            {modal && (
                <ConciliationModal
                    initialRun={modal.initialRun}
                    onChanged={() => runs.mutate()}
                    onClose={() => {
                        setModal(null);
                        runs.mutate();
                    }}
                />
            )}
        </div>
    );
}
