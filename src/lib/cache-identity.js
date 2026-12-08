export const cacheScope = (user, account) =>
  JSON.stringify([
    user?.id ?? '',
    account?.role ?? '',
    account?.active === true,
    account?.must_change_password === true,
  ])
