import { useAuth } from 'auth/context';
import { modalManager } from 'components/Modal';
import { useReceivableClient } from 'hooks/useReceivables';
import { useEffect, useRef, useState } from 'react';
import Alert from 'react-bootstrap/Alert';
import Button from 'react-bootstrap/Button';
import Offcanvas from 'react-bootstrap/Offcanvas';
import Spinner from 'react-bootstrap/Spinner';
import { useReceivablesAccess } from './access';
import { money } from './format';
import OperationForm from './OperationForm';
import PaymentClientPicker from './PaymentClientPicker';
import './PaymentDrawer.css';

export default function PaymentDrawer({ client = null, correction = null, onClose, onChanged, onViewSubmission }) {
    const { can } = useAuth();
    const { canOperate } = useReceivablesAccess();
    const [selected, setSelected] = useState(client);
    const [busy, setBusy] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [discard, setDiscard] = useState(null);
    const [result, setResult] = useState(null);
    const [refreshFailed, setRefreshFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const safeChoice = useRef(null);
    const discardChoice = useRef(null);
    const successTitle = useRef(null);
    const doneButton = useRef(null);
    const account = useReceivableClient(selected?.id, { page: 1, timelinePage: 1, documents: 'pending' });
    const data = selected ? account.data : null;
    const error = selected ? account.error : null;
    const allowed =
        canOperate('payment') &&
        !!data &&
        !data.client.unregistered &&
        !error &&
        !account.isValidating &&
        Number(data.summary.balance) > 0;
    const identity = data?.client || selected;
    useEffect(() => {
        if (discard) safeChoice.current?.focus();
    }, [discard]);
    useEffect(() => {
        if (result) (busy || refreshing ? successTitle : doneButton).current?.focus();
    }, [result, busy, refreshing]);
    const leave = (destination) => {
        setDiscard(null);
        setDirty(false);
        if (destination === 'client') setSelected(null);
        else onClose();
    };
    const cancel = (destination = 'close') => {
        if (busy || refreshing) return;
        if (dirty) setDiscard(destination);
        else leave(destination);
    };
    const resume = () => {
        setDiscard(null);
        setTimeout(() => document.getElementById('cxc-amount')?.focus(), 0);
    };
    const refreshViews = async () => {
        setRefreshing(true);
        const refreshed = await Promise.allSettled([account.mutate(), onChanged()]);
        setRefreshFailed(refreshed.some((entry) => entry.status === 'rejected'));
        setRefreshing(false);
    };
    const success = async (saved) => {
        setDirty(false);
        setResult(saved);
        await refreshViews();
    };
    return (
        <Offcanvas
            manager={modalManager}
            show
            placement="end"
            backdrop
            backdropClassName="cxc-payment-backdrop"
            onHide={() => cancel()}
            restoreFocus={false}
            keyboard={!busy && !refreshing}
            onKeyDown={(event) => {
                if (discard && event.key === 'Tab') {
                    event.preventDefault();
                    const next = document.activeElement === safeChoice.current ? discardChoice : safeChoice;
                    next.current?.focus();
                }
            }}
            onEscapeKeyDown={(event) => {
                if (discard) {
                    event.preventDefault();
                    resume();
                }
            }}
            className="cxc-payment-drawer"
            aria-labelledby="cxc-payment-title"
        >
            <div className="cxc-payment-content" inert={discard ? '' : undefined} aria-hidden={!!discard}>
                <Offcanvas.Header closeButton={!busy && !refreshing} closeLabel="Cerrar abono">
                    <Offcanvas.Title id="cxc-payment-title">
                        {correction ? 'Corregir abono rechazado' : 'Registrar abono'}
                    </Offcanvas.Title>
                </Offcanvas.Header>
                <Offcanvas.Body>
                    {identity && (
                        <section className="cxc-payment-identity" aria-label="Cliente del abono">
                            <div>
                                <h2>{identity.name || identity.id}</h2>
                                <p>
                                    {identity.id} {can('clients.personal') && <>· {identity.rif || 'Sin RIF'}</>} · Ruta{' '}
                                    {identity.ruta || '—'}
                                </p>
                            </div>
                            {!result && (
                                <Button
                                    variant="link"
                                    disabled={busy || refreshing || !!discard}
                                    onClick={() => cancel('client')}
                                >
                                    Cambiar cliente
                                </Button>
                            )}
                            {data && !result && (
                                <div className="cxc-payment-balance">
                                    <span>
                                        Saldo pendiente <small>USD</small>
                                        {error && ' · Sin actualizar'}
                                    </span>
                                    <strong>{money(data.summary.balance)}</strong>
                                </div>
                            )}
                        </section>
                    )}
                    {result ? (
                        <section className="cxc-payment-success" aria-label="Abono registrado">
                            <p className="cxc-payment-success-eyebrow">
                                Abono {result.submission.id.slice(0, 8)}
                                <span className="cxc-badge cxc-badge-pending">Pendiente de aprobación</span>
                            </p>
                            <h2 ref={successTitle} tabIndex={-1}>
                                Abono registrado
                            </h2>
                            <p role="status">
                                {money(result.submission.amount, result.submission.currency)} de{' '}
                                {identity.name || identity.id}.
                            </p>
                            {correction && (
                                <p className="cxc-muted">Corrige el abono rechazado {correction.id.slice(0, 8)}.</p>
                            )}
                            <dl>
                                <div>
                                    <dt>Aplicado al aprobar · USD</dt>
                                    <dd>{money(result.proposal.applied)}</dd>
                                </div>
                                <div>
                                    <dt>Saldo si se aprueba · USD</dt>
                                    <dd>{money(result.proposal.balanceAfter)}</dd>
                                </div>
                            </dl>
                            {Number(result.proposal.excess) > 0 && (
                                <p className="cxc-muted">
                                    Excedente no aplicado: {money(result.proposal.excess)}. No genera saldo a favor ni
                                    devolución.
                                </p>
                            )}
                            {refreshFailed && (
                                <Alert variant="warning" role="alert">
                                    El abono está guardado. No se pudo actualizar la vista; reintenta la consulta, no el
                                    registro.
                                    <Button variant="link" disabled={refreshing} onClick={refreshViews}>
                                        Reintentar consulta
                                    </Button>
                                </Alert>
                            )}
                            <Button ref={doneButton} disabled={busy || refreshing} onClick={onClose}>
                                Listo
                            </Button>
                        </section>
                    ) : !selected ? (
                        <PaymentClientPicker onSelect={setSelected} />
                    ) : (
                        <>
                            {error && (
                                <Alert variant="danger" role="alert">
                                    {error.message}
                                    {data && <p>Saldos sin actualizar.</p>}
                                    <Button
                                        variant="link"
                                        disabled={busy || account.isValidating}
                                        onClick={() => account.mutate()}
                                    >
                                        Reintentar
                                    </Button>
                                </Alert>
                            )}
                            {!data && !error && (
                                <div className="cxc-loading" role="status">
                                    <Spinner animation="border" size="sm" /> Cargando cuenta…
                                </div>
                            )}
                            {data && (
                                <>
                                    {Number(data.summary.balance) <= 0 && (
                                        <Alert variant="info">
                                            El cliente no tiene deuda pendiente para aplicar un abono.
                                        </Alert>
                                    )}
                                    <OperationForm
                                        key={selected.id}
                                        action={{ type: 'payment', correctsId: correction?.id }}
                                        client={data.client}
                                        initial={
                                            correction
                                                ? {
                                                      amount: correction.amount,
                                                      currency: correction.currency,
                                                      rate: correction.rate,
                                                      paymentDate: correction.paymentDate,
                                                      method: correction.method,
                                                      reference: correction.reference,
                                                      bank: correction.bank,
                                                      notes: correction.notes,
                                                  }
                                                : null
                                        }
                                        rate={data.rate}
                                        balance={data.summary.balance}
                                        compact
                                        disabled={!allowed || !!discard}
                                        onCancel={() => cancel()}
                                        onSuccess={success}
                                        onBusyChange={setBusy}
                                        onDirtyChange={setDirty}
                                        onViewSubmission={onViewSubmission}
                                    />
                                </>
                            )}
                        </>
                    )}
                </Offcanvas.Body>
            </div>
            {discard && (
                <div className="cxc-payment-discard-layer">
                    <section className="cxc-payment-discard" role="alert" aria-labelledby="cxc-discard-title">
                        <h2 id="cxc-discard-title">¿Descartar este abono?</h2>
                        <p>Los datos que ingresaste no se guardarán.</p>
                        <div className="cxc-actions">
                            <Button ref={safeChoice} variant="primary" onClick={resume}>
                                Seguir editando
                            </Button>
                            <Button ref={discardChoice} variant="outline-danger" onClick={() => leave(discard)}>
                                Descartar cambios
                            </Button>
                        </div>
                    </section>
                </div>
            )}
        </Offcanvas>
    );
}
