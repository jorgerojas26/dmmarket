export const auditActivities = [
    {
        label: 'Sesiones y seguridad',
        actions: {
            'auth.login_succeeded': 'Inicio de sesión',
            'auth.login_failed': 'Intento de acceso fallido',
            'auth.session_revoked': 'Sesión cerrada o revocada',
            'auth.password_changed': 'Contraseña actualizada',
            'auth.password_change_failed': 'Cambio de contraseña rechazado',
            'auth.enrollment_started': 'Configuración de MFA iniciada',
            'auth.enrollment_failed': 'Configuración de MFA rechazada',
            'auth.mfa_disabled': 'MFA desactivado',
            'auth.mfa_disable_failed': 'Intento fallido de desactivar MFA',
            'auth.mfa_enrolled': 'MFA activado',
            'auth.mfa_verified': 'Código MFA verificado',
            'auth.mfa_failed': 'Código MFA rechazado',
            'auth.reauthenticated': 'Identidad confirmada',
            'auth.reauthentication_failed': 'Confirmación de identidad rechazada',
            'auth.attempts_limited': 'Límite de intentos alcanzado',
        },
    },
    {
        label: 'Usuarios y roles',
        actions: {
            'auth.initial_administrator_created': 'Superusuario creado',
            'auth.user_created': 'Usuario creado',
            'auth.user_enabled': 'Usuario habilitado',
            'auth.user_disabled': 'Usuario deshabilitado',
            'auth.credentials_reset': 'Acceso recuperado',
            'auth.credentials_mfa_reset': 'Acceso y MFA recuperados',
            'auth.local_recovery': 'Recuperación desde el servidor',
            'auth.local_bootstrap': 'Cuenta preparada desde el servidor',
            'auth.role_created': 'Rol creado',
            'auth.default_role_created': 'Rol predeterminado creado',
            'auth.default_role_updated': 'Rol predeterminado restablecido',
            'auth.role_changed': 'Rol actualizado',
            'auth.role_renamed': 'Rol renombrado',
            'auth.user_permissions_changed': 'Permisos adicionales actualizados',
            'auth.user_access_changed': 'Acceso del usuario actualizado',
            'auth.user_roles_changed': 'Roles del usuario actualizados',
            'auth.user_sellers_changed': 'Vendedores vinculados actualizados',
            'auth.commercial_profile_changed': 'Perfil comercial actualizado',
            'auth.user_mfa_policy_changed': 'Exigencia de MFA de la cuenta actualizada',
            'auth.user_mfa_reset': 'Autenticador MFA restablecido',
            'auth.user_lockout_reset': 'Bloqueo de inicio de sesión restablecido',
            'auth.commercial_identity_migrated': 'Identidades comerciales migradas',
        },
    },
    {
        label: 'Operación del sistema',
        actions: {
            'preferences.updated': 'Preferencias del sistema actualizadas',
            'preferences.currency_changed': 'Moneda del negocio actualizada',
            'identity.updated': 'Identidad del sistema actualizada',
            'rates.sync_requested': 'Consulta BCV solicitada',
            'rates.sync_completed': 'Consulta BCV finalizada',
            'rates.sync_failed': 'Consulta BCV fallida',
            'backups.create_requested': 'Respaldo solicitado',
            'backups.create_completed': 'Respaldo finalizado',
            'backups.create_failed': 'Respaldo fallido',
            'cache.clear_requested': 'Limpieza de caché solicitada',
            'cache.clear_completed': 'Caché limpiada',
            'updates.download_requested': 'Descarga de actualización solicitada',
            'updates.download_completed': 'Descarga de actualización finalizada',
            'updates.apply_requested': 'Instalación de actualización solicitada',
            'updates.apply_completed': 'Instalación de actualización finalizada',
            'reports.export_prepared': 'Exportación preparada',
        },
    },
    {
        label: 'Comisiones y cobranza',
        actions: {
            'commissions.updated': 'Comisiones actualizadas',
            'receivables.payment': 'Abono registrado',
            'receivables.void': 'Abono anulado',
            'receivables.close': 'Deuda cerrada',
            'receivables.reopen': 'Deuda reabierta',
        },
    },
];

const labels = new Map(auditActivities.flatMap((group) => Object.entries(group.actions)));
const reasons = new Map(
    Object.entries({
        password: 'Contraseña incorrecta',
        'account-disabled': 'Cuenta deshabilitada',
        'credentials-changed': 'Las credenciales cambiaron durante la comprobación',
        'unknown-account': 'La cuenta no existe',
        'username-invalid': 'Usuario con formato no válido',
        'temporary-credential': 'Contraseña temporal vencida',
        account: 'Límite de intentos de la cuenta',
        source: 'Límite de intentos del equipo',
        logout: 'Cierre de sesión',
        'idle-expiry': 'Sesión cerrada por inactividad',
        'absolute-expiry': 'Sesión cerrada por el límite de doce horas',
        'temporary-expiry': 'Contraseña temporal vencida',
        'credentials-reset': 'Un administrador restableció la contraseña',
        'account-status': 'Un administrador cambió el estado de la cuenta',
        'server-local-initialization': 'Configuración inicial desde el servidor',
    }),
);

export function auditActivity(action) {
    return labels.get(action) || 'Evento del sistema';
}

export function auditReason(value) {
    return reasons.get(value) || value;
}

export function auditDate(timestamp, time = false) {
    return new Intl.DateTimeFormat('es-VE', {
        timeZone: 'UTC',
        ...(time ? { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false } : { dateStyle: 'medium' }),
    }).format(new Date(Number(timestamp)));
}
