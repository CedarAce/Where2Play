// Shared by the site and the updater.

/** The service a subscription belongs to: ps, xbox or switch. */
export const serviceOf = sub => (sub.startsWith('ps') ? 'ps' : sub.startsWith('gp') ? 'xbox' : 'switch');

export const servicesOf = game => [...new Set(Object.keys(game.subs ?? {}).map(serviceOf))];
