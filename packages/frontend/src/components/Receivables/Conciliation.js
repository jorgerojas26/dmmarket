import {
    approvePaymentSubmission,
    approveVerifiedPayments,
    fetchPaymentSubmission,
    uploadBankStatement,
} from 'api/receivables';
import { useAuth } from 'auth/context';
import { reportPdf } from 'branding/report';
import Modal from 'components/Modal';
import { useConciliationRun, useConciliationRuns } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Dropdown from 'react-bootstrap/Dropdown';
import Spinner from 'react-bootstrap/Spinner';
import conciliationPdf from './conciliation-pdf';
import { bankOf, comparisonOf, conciliationRows, suffixLength } from './conciliation-rows';
import { dateLabel, dateTimeLabel, money, monthDay } from './format';
import './Conciliation.css';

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

function ApprovalConfirm({ target, busy, amounts, onCancel, onConfirm }) {
    if (!target) return null;
    const single = target.kind === 'row';
    const row = single ? target.row : null;
    const bank = single ? bankOf(row) : null;
    const figure = (value, label) => (
        <div key={label}>
            <span className="cxc-confirm-value">{value}</span>
            <span className="cxc-confirm-label">{label}</span>
        </div>
    );

    return (
        <Modal show onHide={busy ? undefined : onCancel} centered className="cxc-conciliation-confirm">
            <Modal.Header closeButton={!busy} closeLabel="Cerrar confirmación">
                <Modal.Title>{single ? 'Aprobar abono' : `Aprobar ${target.count} abonos`}</Modal.Title>
            </Modal.Header>
            <Modal.Body>
                {single ? (
                    <>
                        <p className="cxc-confirm-client">{row.client.name}</p>
                        <div className="cxc-confirm-figures">
                            {amounts && figure(money(row.amount, row.currency), 'Importe')}
                            {figure(dateLabel(row.date), 'Fecha del pago')}
                        </div>
                        <dl className="cxc-confirm-refs">
                            <div>
                                <dt>Abono</dt>
                                <dd>{row.reference || '—'}</dd>
                            </div>
                            <div>
                                <dt>Banco</dt>
                                <dd>{bank?.reference || '—'}</dd>
                            </div>
                        </dl>
                        {row.result !== 'VERIFIED' && (
                            <span className="cxc-confirm-badge">Sin respaldo en el extracto</span>
                        )}
                    </>
                ) : (
                    <div className="cxc-confirm-figures">
                        {figure(target.count, target.count === 1 ? 'Abono' : 'Abonos')}
                        {amounts && figure(amountText(target.total), 'Total')}
                    </div>
                )}
            </Modal.Body>
            <Modal.Footer>
                <Button variant="outline-secondary" onClick={onCancel} disabled={busy}>
                    Cancelar
                </Button>
                <Button variant="primary" onClick={onConfirm} disabled={busy}>
                    {busy ? 'Aprobando…' : single ? 'Aprobar abono' : `Aprobar ${target.count}`}
                </Button>
            </Modal.Footer>
        </Modal>
    );
}

function RunBody({ run, onPrint, onApproveRow, approvingRow }) {
    const { can } = useAuth();
    const { statements } = run;
    const amounts = can('amounts');
    const canReview = can('receivables.review');
    const rows = conciliationRows(run);
    const unused = run.unused || [];
    const confirmed = rows.filter((row) => row.result === 'VERIFIED').length;
    const unconfirmed = rows.length - confirmed;
    const currencies = new Set(rows.flatMap((row) => [row.currency, bankOf(row)?.currency]).filter(Boolean));
    const currency = currencies.size === 1 ? [...currencies][0] : null;
    const amountHead = (
        <>
            Importe
            {currency ? (
                <span className="cxc-conciliation-currency"> ({currency === 'BsS' ? 'Bs' : currency})</span>
            ) : null}
        </>
    );
    const amount = (value, code) => (currency ? money(value, code).replace(/^[^\d-]*/, '') : money(value, code));
    const marked = (value, tone, tail = 0) => {
        if (!value) return '—';
        if (!tone) return value;
        if (tail > 0 && value.length > tail)
            return (
                <>
                    {value.slice(0, -tail)}
                    <span className={`cxc-hl cxc-hl-${tone}`}>{value.slice(-tail)}</span>
                </>
            );
        return <span className={`cxc-hl cxc-hl-${tone}`}>{value}</span>;
    };

    return (
        <>
            <ul className="cxc-conciliation-files">
                {statements.map((statement) => (
                    <li key={statement.id} title={statement.file}>
                        <span className="cxc-conciliation-bank">{statement.bank}</span>
                        <span>
                            {statement.from === statement.to
                                ? dateLabel(statement.from)
                                : `${monthDay(statement.from)} – ${dateLabel(statement.to)}`}
                        </span>
                    </li>
                ))}
            </ul>

            <div className="cxc-conciliation-summary">
                <span className="cxc-conciliation-pill cxc-conciliation-pill-good">
                    ✓ {confirmed} {confirmed === 1 ? 'confirmado' : 'confirmados'}
                </span>
                {unconfirmed > 0 && (
                    <span className="cxc-conciliation-pill cxc-conciliation-pill-bad">
                        ✗ {unconfirmed} sin respaldo
                    </span>
                )}
                <Dropdown align="end" className="cxc-conciliation-print">
                    <Dropdown.Toggle variant="outline-secondary" size="sm" id="cxc-conciliation-print">
                        Imprimir
                    </Dropdown.Toggle>
                    <Dropdown.Menu variant="dark">
                        {confirmed > 0 && (
                            <Dropdown.Item onClick={() => onPrint('verified')}>Confirmados · {confirmed}</Dropdown.Item>
                        )}
                        {unconfirmed > 0 && (
                            <Dropdown.Item onClick={() => onPrint('unverified')}>
                                Sin respaldo · {unconfirmed}
                            </Dropdown.Item>
                        )}
                    </Dropdown.Menu>
                </Dropdown>
            </div>

            <div className="table-container cxc-conciliation-rows">
                {rows.length === 0 && unused.length === 0 ? (
                    <p className="cxc-empty">No hay abonos pendientes con fecha en este período.</p>
                ) : (
                    <table className="data-table cxc-conciliation-compare">
                        <thead>
                            <tr className="cxc-conciliation-groups">
                                <th>
                                    <span className="visually-hidden">Respaldo</span>
                                </th>
                                <th colSpan={amounts ? 4 : 3}>Abono registrado</th>
                                <th className="cxc-conciliation-split" colSpan={amounts ? 3 : 2}>
                                    En el extracto
                                </th>
                                {canReview && (
                                    <th>
                                        <span className="visually-hidden">Aprobación</span>
                                    </th>
                                )}
                            </tr>
                            <tr>
                                <th>
                                    <span className="visually-hidden">Respaldo</span>
                                </th>
                                <th>Fecha</th>
                                <th>Cliente</th>
                                <th>Referencia</th>
                                {amounts && <th>{amountHead}</th>}
                                <th className="cxc-conciliation-split cxc-conciliation-bankcol">Fecha</th>
                                <th className="cxc-conciliation-bankcol">Referencia</th>
                                {amounts && <th className="cxc-conciliation-bankcol">{amountHead}</th>}
                                {canReview && (
                                    <th>
                                        <span className="visually-hidden">Aprobación</span>
                                    </th>
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => {
                                const bank = bankOf(row);
                                const confirmed = row.result === 'VERIFIED';
                                const compare = comparisonOf(row, bank);
                                const refTone = confirmed ? 'same' : compare.referenceDiffers ? 'diff' : null;
                                const amountTone = !confirmed && compare.amountDiffers ? 'diff' : null;
                                return (
                                    <tr
                                        key={row.id}
                                        className={confirmed ? 'cxc-conciliation-good' : 'cxc-conciliation-bad'}
                                    >
                                        <td
                                            className="cxc-conciliation-mark"
                                            title={confirmed ? 'El banco lo registró' : 'El banco no lo confirma'}
                                        >
                                            {confirmed ? '✓' : '✗'}
                                        </td>
                                        <td className="cxc-conciliation-date">{dateLabel(row.date)}</td>
                                        <td>{row.client.name}</td>
                                        <td className="cxc-conciliation-ref">{marked(row.reference, refTone)}</td>
                                        {amounts && <td className="cxc-numeric">{amount(row.amount, row.currency)}</td>}
                                        <td className="cxc-conciliation-date cxc-conciliation-split cxc-conciliation-bankcol">
                                            {bank ? dateLabel(bank.date) : '—'}
                                        </td>
                                        <td className="cxc-conciliation-ref cxc-conciliation-bankcol">
                                            {marked(
                                                bank?.reference,
                                                refTone,
                                                confirmed && compare.partial
                                                    ? suffixLength(bank?.reference, row.reference)
                                                    : 0,
                                            )}
                                        </td>
                                        {amounts && (
                                            <td className="cxc-numeric cxc-conciliation-bankcol">
                                                {bank ? marked(amount(bank.amount, bank.currency), amountTone) : '—'}
                                            </td>
                                        )}
                                        {canReview && (
                                            <td className="cxc-conciliation-action">
                                                {row.approval === 'PENDING' ? (
                                                    <Button
                                                        size="sm"
                                                        variant="primary"
                                                        className="cxc-conciliation-approve"
                                                        disabled={Boolean(approvingRow)}
                                                        title="Aprobar este abono"
                                                        onClick={() => onApproveRow(row)}
                                                    >
                                                        {approvingRow === row.id ? '…' : 'Aprobar'}
                                                    </Button>
                                                ) : (
                                                    <span className="cxc-muted">aprobado</span>
                                                )}
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                            {unused.map((line) => (
                                <tr key={`unused-${line.id}`} className="cxc-conciliation-bad">
                                    <td
                                        className="cxc-conciliation-mark"
                                        title="El extracto no tiene un abono registrado"
                                    >
                                        ✗
                                    </td>
                                    <td className="cxc-conciliation-date">—</td>
                                    <td className="cxc-muted">Sin abono registrado</td>
                                    <td className="cxc-conciliation-ref">—</td>
                                    {amounts && <td className="cxc-numeric">—</td>}
                                    <td className="cxc-conciliation-date cxc-conciliation-split cxc-conciliation-bankcol">
                                        {dateLabel(line.date)}
                                    </td>
                                    <td className="cxc-conciliation-ref cxc-conciliation-bankcol">
                                        {marked(line.reference, 'diff')}
                                    </td>
                                    {amounts && (
                                        <td className="cxc-numeric cxc-conciliation-bankcol">
                                            {amount(line.amount, line.currency)}
                                        </td>
                                    )}
                                    {canReview && <td className="cxc-conciliation-action" />}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </>
    );
}

export function ConciliationModal({ initialRun = null, onClose, onChanged }) {
    const { can, runPrivileged } = useAuth();
    const picker = useRef(null);
    const zone = useRef(null);
    const [run, setRun] = useState(initialRun);
    const [step, setStep] = useState(initialRun ? 'view' : 'drop');
    const [uploads, setUploads] = useState(null);
    const [progress, setProgress] = useState(null);
    const [approving, setApproving] = useState(false);
    const [approvingRow, setApprovingRow] = useState(null);
    const [confirming, setConfirming] = useState(null);
    const [outcome, setOutcome] = useState(null);
    const [error, setError] = useState('');
    const detail = useConciliationRun(run);
    const busy = step === 'processing' || approving;
    const data = detail.data || null;
    const pending = (data?.data || []).filter((row) => row.result === 'VERIFIED' && row.approval === 'PENDING');
    const applied = outcome
        ? sumByCurrency(outcome.approved.map((item) => ({ currency: item.currency, amount: item.applied })))
        : [];
    const notice = outcome
        ? `✓ ${[
              `${outcome.approved.length} ${outcome.approved.length === 1 ? 'abono aprobado' : 'abonos aprobados'}`,
              applied.length ? `${amountText(applied)} aplicados` : null,
              outcome.failed.length ? `${outcome.failed.length} sin aprobar` : null,
          ]
              .filter(Boolean)
              .join(' · ')}`
        : '';
    const status = error ? { tone: 'danger', text: error } : notice ? { tone: 'success', text: notice } : null;

    const approveRow = async (row) => {
        setApprovingRow(row.id);
        setError('');
        setOutcome(null);
        try {
            const account = await fetchPaymentSubmission(row.id);
            if (!account.proposal?.snapshot)
                throw new Error(account.proposalError || 'No se pudo calcular la aplicación del abono.');
            const response = await runPrivileged(() =>
                approvePaymentSubmission(row.id, { snapshot: account.proposal.snapshot, run: data.run.id }),
            );
            setOutcome({
                approved: [
                    {
                        id: row.id,
                        currency: row.currency,
                        applied: response?.result?.applied || null,
                        excess: response?.result?.excess || null,
                    },
                ],
                failed: [],
                skipped: [],
            });
            await detail.mutate();
            onChanged();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setApprovingRow(null);
        }
    };
    const print = (scope) => {
        if (data) reportPdf(conciliationPdf(data, scope, { amounts: can('amounts') })).open();
    };
    const approve = async () => {
        setApproving(true);
        setError('');
        setOutcome(null);
        try {
            const response = await runPrivileged(() =>
                approveVerifiedPayments(
                    pending.map((row) => row.id),
                    data.run.id,
                ),
            );
            setOutcome(response);
            await detail.mutate();
            onChanged();
        } catch (failure) {
            setError(failure.message);
        } finally {
            setApproving(false);
        }
    };
    const send = async (files) => {
        if (!files.length || busy) return;
        setStep('processing');
        setUploads([]);
        const collected = [];
        let created = null;
        let existing = null;
        for (const [index, file] of files.entries()) {
            setProgress({ current: index + 1, total: files.length, name: file.name });
            try {
                const result = await uploadBankStatement(file, created);
                if (result.estado === 'importado' && !created) created = result.run || null;
                if (!created && result.estado === 'duplicado') existing = existing ?? result.run ?? null;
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
        if (created || existing) setRun(created || existing);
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
                ? `Conciliación · ${data.run.files} ${data.run.files === 1 ? 'archivo' : 'archivos'}`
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
                        <RunBody
                            run={data}
                            onPrint={print}
                            onApproveRow={(row) => setConfirming({ kind: 'row', row })}
                            approvingRow={approvingRow}
                        />
                    ))}
            </Modal.Body>
            <Modal.Footer>
                {status && (
                    <span
                        className={`cxc-conciliation-status is-${status.tone}`}
                        role={status.tone === 'danger' ? 'alert' : 'status'}
                        title={status.text}
                    >
                        {status.text}
                    </span>
                )}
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
                <Button variant="outline-secondary" onClick={onClose} disabled={busy}>
                    Cancelar
                </Button>
                {step === 'view' && pending.length > 0 && (
                    <Button
                        variant="primary"
                        onClick={() =>
                            setConfirming({
                                kind: 'all',
                                count: pending.length,
                                total: sumByCurrency(
                                    pending.map((row) => ({ currency: row.currency, amount: row.amount })),
                                ),
                            })
                        }
                        disabled={busy || !can('receivables.review')}
                    >
                        {approving ? 'Aprobando…' : `Aprobar ${pending.length}`}
                    </Button>
                )}
                {busy && step === 'processing' && (
                    <span className="cxc-conciliation-progress" role="status">
                        <Spinner animation="border" size="sm" /> Leyendo…
                    </span>
                )}
            </Modal.Footer>
            <ApprovalConfirm
                target={confirming}
                busy={Boolean(approving) || Boolean(approvingRow)}
                amounts={can('amounts')}
                onCancel={() => setConfirming(null)}
                onConfirm={() => {
                    const target = confirming;
                    setConfirming(null);
                    if (!target) return;
                    if (target.kind === 'row') approveRow(target.row);
                    else approve();
                }}
            />
        </Modal>
    );
}

export default function Conciliation({ onChanged }) {
    const { can } = useAuth();
    const [page, setPage] = useState(1);
    const [modal, setModal] = useState(null);
    const runs = useConciliationRuns({ page, limit: 20 });
    const refresh = () => Promise.all([runs.mutate(), onChanged?.()]);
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
                            disabled={!canReconcile}
                            title={canReconcile ? undefined : 'Tu cuenta no puede importar extractos'}
                            onClick={() => setModal({ initialRun: null })}
                        >
                            + Conciliación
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
                                        <th>Encontrados</th>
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
                    onChanged={refresh}
                    onClose={() => {
                        setModal(null);
                        runs.mutate();
                    }}
                />
            )}
        </div>
    );
}
