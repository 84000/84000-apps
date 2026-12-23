import { connect } from './load';

const opened = async (url: string) => {
  const { sql, target } = connect(url);
  const { ssl } = sql.options;
  await sql.end();
  return { target, ssl };
};

describe('connect', () => {
  it('names the database without its credentials', async () => {
    const { target } = await opened('postgres://me:hidden@db.test:6543/app');
    expect(target).toBe('db.test:6543/app');
  });

  it.each([
    'postgres://me.ref:123/hidden@db.test:5432/app',
    'postgres://me.ref:123?hidden@db.test:5432/app',
    'postgres://me.ref:123#hidden@db.test:5432/app',
    'postgres://me.ref:123/hidden?hidden@db.test:5432/app',
    'https://me:hidden@db.test/app',
    'hidden',
  ])('refuses %s without repeating it', (url) => {
    expect(() => connect(url)).toThrow(/^the database URL (?!.*(hidden|123))/);
  });

  it.each([
    ['postgres://me:pw@db.test/app', 'require'],
    ['postgres://me:pw@db.test/app?sslmode=', 'require'],
    ['postgres://me:pw@localhost/app?host=db.test', 'require'],
    ['postgres://me:pw@localhost/app?host=localhost&host=db.test', 'require'],
    ['postgres://me:pw@localhost/app', false],
  ])('encrypts a remote connection: %s', async (url, ssl) => {
    expect((await opened(url)).ssl).toBe(ssl);
  });

  it('names the host that the client goes to', async () => {
    const { target } = await opened(
      'postgres://me:pw@localhost/app?host=db.test',
    );
    expect(target).toBe('db.test:5432/app');
  });
});
