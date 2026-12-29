import { describe, expect, it } from 'vitest';
import { readValue, rewrite } from '../src/steps/env.js';
import { portableDump, withDatabase } from '../src/steps/postgres.js';

describe('env files', () => {
  it('changes only the named keys and keeps quotes, comments and export', () => {
    const input = '# local\nexport PORT=3000 # web\nSECRET="a=b#c"\nURL="x"\r\n';
    const { content, found } = rewrite(input, { PORT: () => '4000', URL: () => 'y' });
    expect(content).toBe('# local\nexport PORT=4000 # web\nSECRET="a=b#c"\nURL="y"\r\n');
    expect([...found]).toEqual(['PORT', 'URL']);
  });

  it('ignores lines inside a multiline value', () => {
    const input = 'KEY="line one\nPORT=1\nend"\nPORT=2\n';
    expect(rewrite(input, { PORT: () => '9' }).content).toBe('KEY="line one\nPORT=1\nend"\nPORT=9\n');
    expect(readValue(input, 'PORT')).toBe('2');
  });

  it('keeps the credentials and options of a database URL', () => {
    expect(withDatabase('postgres://u:p%40ss@db:5433/app?sslmode=require', 'app_wt_x')).toBe(
      'postgres://u:p%40ss@db:5433/app_wt_x?sslmode=require',
    );
  });
});

describe('database dumps', () => {
  it('drops the setting older servers reject, but not the same text in data', () => {
    const data = 'COPY t FROM stdin;\nSET transaction_timeout = 0;\n';
    expect(portableDump(`SET lock_timeout = 0;\nSET transaction_timeout = 0;\n${data}`)).toBe(
      `SET lock_timeout = 0;\n${data}`,
    );
  });
});
