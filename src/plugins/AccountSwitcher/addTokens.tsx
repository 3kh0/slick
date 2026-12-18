import type { SlickAPI } from '$slick';
import type { WorkspaceAccountSummary } from './session.ts';
import { parseTokenPairs, type TokenPair } from './tokens.ts';

export type ImportResult = { ok: true; account: WorkspaceAccountSummary } | { ok: false; error: string };

type Row = { key: string; ok: boolean; title: string; detail: string };

export function makeAddTokens(host: { api: SlickAPI; importTokens: (pairs: TokenPair[]) => Promise<ImportResult[]> }) {
  const { Button } = host.api.elements;

  return function AddTokens() {
    const [bulk, setBulk] = React.useState(false);
    const [xoxc, setXoxc] = React.useState('');
    const [xoxd, setXoxd] = React.useState('');
    const [text, setText] = React.useState('');
    const [busy, setBusy] = React.useState(false);
    const [rows, setRows] = React.useState<Row[]>([]);
    const added = rows.filter((row) => row.ok).length;

    const parsed = React.useMemo(
      () => parseTokenPairs(bulk ? text : `${xoxc.trim()},${xoxd.trim()}`),
      [bulk, text, xoxc, xoxd],
    );
    const ready = parsed.pairs.length > 0 && (bulk || !parsed.errors.length) && !busy;

    const submit = async () => {
      if (!ready) return;
      setBusy(true);
      const parseRows: Row[] = bulk
        ? parsed.errors.map((error) => ({
            key: `parse-${error.line}`,
            ok: false,
            title: error.line ? `Line ${error.line}` : 'Too many lines',
            detail: error.message,
          }))
        : [];
      setRows([...parseRows, { key: 'pending', ok: true, title: 'Adding…', detail: '' }]);
      try {
        const results = await host.importTokens(parsed.pairs);
        const resultRows = results.map((result, index): Row => {
          const key = parsed.pairs[index]!.xoxc;
          return result.ok
            ? { key, ok: true, title: result.account.label ?? result.account.userId, detail: 'Added' }
            : { key, ok: false, title: bulk ? `Line ${parsed.lines[index]}` : 'Not added', detail: result.error };
        });
        setRows([...parseRows, ...resultRows]);
        if (results.every((result) => result.ok)) {
          setXoxc('');
          setXoxd('');
          if (!parseRows.length) setText('');
        }
      } catch (error) {
        setRows([
          ...parseRows,
          { key: 'error', ok: false, title: 'Could not add', detail: error instanceof Error ? error.message : '' },
        ]);
      }
      setBusy(false);
    };

    return (
      <form
        className="slick-tokens"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="slick-tokens__tabs" role="group" aria-label="How many accounts">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={bulk === value}
              className="slick-tokens__tab"
              onClick={() => {
                setBulk(value);
                setRows([]);
              }}
            >
              {value ? 'Bulk add' : 'One account'}
            </button>
          ))}
        </div>
        <p className="slick-tokens__hint">
          {bulk
            ? 'Paste one account per line as xoxc-token,xoxd-cookie.'
            : 'Paste the xoxc token from localConfig_v2 and the d cookie (xoxd) from the same sign-in.'}{' '}
          Tokens are checked with Slack and stored on this computer like your other saved accounts.
        </p>
        {bulk ? (
          <textarea
            className="c-input_text slick-tokens__bulk"
            aria-label="Tokens, one account per line"
            placeholder={'xoxc-…,xoxd-…\nxoxc-…,xoxd-…'}
            spellCheck={false}
            autoComplete="off"
            rows={7}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        ) : (
          <>
            <label className="slick-tokens__field">
              <span>xoxc token</span>
              <input
                className="c-input_text"
                type="password"
                placeholder="xoxc-…"
                spellCheck={false}
                autoComplete="off"
                value={xoxc}
                onChange={(event) => setXoxc(event.target.value)}
              />
            </label>
            <label className="slick-tokens__field">
              <span>xoxd cookie</span>
              <input
                className="c-input_text"
                type="password"
                placeholder="xoxd-…"
                spellCheck={false}
                autoComplete="off"
                value={xoxd}
                onChange={(event) => setXoxd(event.target.value)}
              />
            </label>
          </>
        )}
        <div className="slick-tokens__actions">
          <Button type="primary" size="medium" disabled={!ready} onClick={() => void submit()}>
            {busy ? 'Adding…' : bulk && parsed.pairs.length > 1 ? `Add ${parsed.pairs.length} accounts` : 'Add account'}
          </Button>
          {bulk && text.trim() && (
            <span className="slick-tokens__count">
              {parsed.pairs.length} found
              {parsed.errors.length ? ` · ${parsed.errors.length} skipped` : ''}
            </span>
          )}
        </div>
        <p className="slick-tokens__status" role="status">
          {busy ? 'Adding…' : rows.length ? `${added} added, ${rows.length - added} not added` : ''}
        </p>
        {rows.length > 0 && (
          <ul className="slick-tokens__results">
            {rows.map((row) => (
              <li key={row.key} data-ok={row.ok}>
                <strong>{row.title}</strong>
                {row.detail && <span>{row.detail}</span>}
              </li>
            ))}
          </ul>
        )}
      </form>
    );
  };
}

export const TOKENS_CSS = `
.slick-tokens { display: flex; flex-direction: column; gap: 12px; }
.slick-tokens__tabs { display: flex; gap: 4px; padding: 3px; border-radius: 8px; background: var(--dt_color-surf-sec, #fff1); align-self: flex-start; }
.slick-tokens__tab {
  border: 0; background: none; padding: 4px 12px; border-radius: 6px; cursor: pointer;
  font: inherit; font-size: 13px; font-weight: 600; color: var(--dt_color-content-sec, inherit);
}
.slick-tokens__tab[aria-pressed="true"] { background: var(--dt_color-surf-pry, #fff); color: var(--dt_color-content-pry, inherit); box-shadow: 0 1px 2px #0002; }
.slick-tokens__hint { margin: 0; font-size: 13px; line-height: 1.45; color: var(--dt_color-content-sec, inherit); }
.slick-tokens__field { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 700; }
.slick-tokens__field input, .slick-tokens__bulk { width: 100%; box-sizing: border-box; margin: 0; font-family: Monaco, Menlo, Consolas, monospace; font-size: 12px; }
.slick-tokens__bulk { min-height: 140px; padding: 8px 10px; resize: vertical; white-space: pre; overflow-wrap: normal; }
.slick-tokens__actions { display: flex; align-items: center; gap: 12px; }
.slick-tokens__count { font-size: 13px; color: var(--dt_color-content-sec, inherit); }
.slick-tokens__status { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.slick-tokens__results { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow-y: auto; }
.slick-tokens__results li { display: flex; gap: 8px; font-size: 13px; padding: 6px 10px; border-radius: 6px; background: var(--dt_color-surf-sec, #fff1); }
.slick-tokens__results li strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 45%; }
.slick-tokens__results li span { color: var(--dt_color-content-sec, inherit); }
.slick-tokens__results li[data-ok="true"] span { color: #2bac76; }
.slick-tokens__results li[data-ok="false"] span { color: var(--dt_color-content-imp, #e01e5a); }
`;
