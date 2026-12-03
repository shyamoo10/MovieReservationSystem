import { useEffect, useState } from 'react';
import {
  adminBanUser,
  adminDemoteUser,
  adminGetUsers,
  adminPromoteUser,
  adminRemoveUser,
  adminUnbanUser,
} from '../../api.js';
import { useAuth } from '../../auth/AuthProvider.jsx';
import StatusMessage from '../StatusMessage.jsx';

export default function AdminUsers() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [busyKey, setBusyKey] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    setError(null);

    adminGetUsers({ signal: controller.signal })
      .then((list) => {
        if (controller.signal.aborted) return;
        setUsers(list);
        setStatus('ready');
      })
      .catch((loadError) => {
        if (controller.signal.aborted || loadError.name === 'AbortError') return;
        setError(loadError);
        setStatus('error');
      });

    return () => controller.abort();
  }, [reloadToken]);

  const applyUpdate = (updated) => {
    setUsers((list) => list.map((user) => (user.id === updated.id ? { ...user, ...updated } : user)));
  };

  const runAction = async (action, target, successMessage) => {
    setBusyKey(`${action}:${target.id}`);
    setActionError(null);
    setNotice('');

    try {
      let updated = target;

      if (action === 'promote') updated = await adminPromoteUser(target.id);
      else if (action === 'demote') updated = await adminDemoteUser(target.id);
      else if (action === 'ban') updated = await adminBanUser(target.id);
      else if (action === 'unban') updated = await adminUnbanUser(target.id);
      else if (action === 'remove') {
        await adminRemoveUser(target.id);
        updated = { ...target, removed: true, banned: true };
      }

      applyUpdate(updated);
      if (action === 'remove') setReloadToken((token) => token + 1);
      setNotice(successMessage);
    } catch (actionFailure) {
      setActionError(actionFailure.message);
    } finally {
      setBusyKey(null);
      setConfirm(null);
    }
  };

  const handlePromote = (target) =>
    runAction('promote', target, `${target.name} is now an admin.`);

  const handleDemote = (target) =>
    runAction('demote', target, `${target.name} is a regular user again.`);

  const handleBan = (target) =>
    runAction('ban', target, `${target.name} is banned and can no longer log in or book.`);

  const handleUnban = (target) =>
    runAction('unban', target, `${target.name} can log in and book again.`);

  const handleRemove = (target) =>
    runAction(
      'remove',
      target,
      `${target.name}'s account is disabled and their upcoming reservations are cancelled.`,
    );

  const confirmTarget = confirm
    ? users.find((user) => user.id === confirm.userId) ?? null
    : null;

  const actorIsMain = Boolean(currentUser?.isMainAdmin);

  return (
    <div className="admin-section">
      <div className="admin-section__head">
        <div>
          <h2 className="panel__title">Users</h2>
          <p className="muted">
            The seeded admin is the main admin: only they can manage other admins.
          </p>
        </div>
        <button
          type="button"
          className="button button--secondary button--sm"
          onClick={() => setReloadToken((token) => token + 1)}
        >
          Refresh
        </button>
      </div>

      {notice ? (
        <p className="inline-note inline-note--success" role="status">
          {notice}
        </p>
      ) : null}

      {actionError ? (
        <p className="inline-note inline-note--error" role="alert">
          {actionError}
        </p>
      ) : null}

      {confirm && confirmTarget ? (
        <div className="confirm-bar" role="alertdialog" aria-label="Confirm account action">
          <p className="confirm-bar__text">
            {confirm.action === 'ban'
              ? `Ban ${confirmTarget.name}? They will not be able to log in or book until unbanned.`
              : `Remove ${confirmTarget.name}? Their account is disabled and their upcoming reservations are cancelled. Past bookings are kept for reports.`}
          </p>
          <span className="confirm-bar__actions">
            <button
              type="button"
              className="button button--danger button--sm"
              onClick={() =>
                confirm.action === 'ban' ? handleBan(confirmTarget) : handleRemove(confirmTarget)
              }
              disabled={Boolean(busyKey)}
            >
              {busyKey ? 'Working…' : confirm.action === 'ban' ? 'Yes, ban' : 'Yes, remove'}
            </button>
            <button
              type="button"
              className="button button--secondary button--sm"
              onClick={() => setConfirm(null)}
              disabled={Boolean(busyKey)}
            >
              Keep account
            </button>
          </span>
        </div>
      ) : null}

      {status === 'loading' ? <p className="muted">Loading accounts…</p> : null}

      {status === 'error' ? (
        <StatusMessage
          tone="error"
          title="Could not load accounts"
          actionLabel="Try again"
          onAction={() => setReloadToken((token) => token + 1)}
        >
          {error?.message}
        </StatusMessage>
      ) : null}

      {status === 'ready' ? (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Reservations</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const isSelf = currentUser?.id === user.id;
                const isAdminTarget = user.role === 'ADMIN';
                const isMainTarget = Boolean(user.isMainAdmin);
                const isRemoved = Boolean(user.removed);
                const isBanned = Boolean(user.banned);
                const busy = (action) => busyKey === `${action}:${user.id}`;

                // Mirrors the rules enforced in api.js / mockStore.js.
                const canPromote =
                  !isSelf && !isAdminTarget && !isMainTarget && !isRemoved && !isBanned;
                const canDemote =
                  actorIsMain && !isSelf && isAdminTarget && !isMainTarget && !isRemoved;
                const canBan =
                  !isSelf &&
                  !isMainTarget &&
                  !isRemoved &&
                  !isBanned &&
                  (!isAdminTarget || actorIsMain);
                const canUnban =
                  !isSelf &&
                  !isMainTarget &&
                  !isRemoved &&
                  isBanned &&
                  (!isAdminTarget || actorIsMain);
                const canRemove =
                  !isSelf && !isMainTarget && !isRemoved && (!isAdminTarget || actorIsMain);
                const hasActions = canPromote || canDemote || canBan || canUnban || canRemove;

                return (
                  <tr key={user.id}>
                    <td>
                      {user.name}
                      {isSelf ? <span className="muted"> (you)</span> : null}
                    </td>
                    <td>{user.email}</td>
                    <td>
                      <span className="cell-stack">
                        <span className={`badge${isAdminTarget ? ' badge--admin' : ''}`}>
                          {isAdminTarget ? 'admin' : 'user'}
                        </span>
                        {isMainTarget ? (
                          <span className="badge badge--main-admin">main admin</span>
                        ) : null}
                      </span>
                    </td>
                    <td>
                      {isRemoved ? (
                        <span className="badge badge--removed">removed</span>
                      ) : isBanned ? (
                        <span className="badge badge--banned">banned</span>
                      ) : (
                        <span className="badge">active</span>
                      )}
                    </td>
                    <td>{user.reservationCount ?? 0}</td>
                    <td>
                      <span className="row-actions row-actions--end">
                        {isMainTarget ? (
                          <span className="muted">Main admin</span>
                        ) : isSelf ? (
                          <span className="muted">Your account</span>
                        ) : isRemoved ? (
                          <span className="muted">Account disabled</span>
                        ) : hasActions ? (
                          <>
                            {canPromote ? (
                              <button
                                type="button"
                                className="button button--secondary button--sm"
                                onClick={() => handlePromote(user)}
                                disabled={busy('promote')}
                              >
                                {busy('promote') ? 'Promoting…' : 'Make admin'}
                              </button>
                            ) : null}
                            {canDemote ? (
                              <button
                                type="button"
                                className="button button--secondary button--sm"
                                onClick={() => handleDemote(user)}
                                disabled={busy('demote')}
                              >
                                {busy('demote') ? 'Demoting…' : 'Make user'}
                              </button>
                            ) : null}
                            {canBan ? (
                              <button
                                type="button"
                                className="button button--secondary button--sm"
                                onClick={() => {
                                  setActionError(null);
                                  setNotice('');
                                  setConfirm({ userId: user.id, action: 'ban' });
                                }}
                                disabled={Boolean(busyKey)}
                              >
                                Ban
                              </button>
                            ) : null}
                            {canUnban ? (
                              <button
                                type="button"
                                className="button button--secondary button--sm"
                                onClick={() => handleUnban(user)}
                                disabled={busy('unban')}
                              >
                                {busy('unban') ? 'Unbanning…' : 'Unban'}
                              </button>
                            ) : null}
                            {canRemove ? (
                              <button
                                type="button"
                                className="button button--danger button--sm"
                                onClick={() => {
                                  setActionError(null);
                                  setNotice('');
                                  setConfirm({ userId: user.id, action: 'remove' });
                                }}
                                disabled={Boolean(busyKey)}
                              >
                                Remove
                              </button>
                            ) : null}
                          </>
                        ) : (
                          <span className="muted">Main admin only</span>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
