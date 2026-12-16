// Separate probe entry. Google Identity Services issues a short-lived token in memory.
interface TokenResponse {
  access_token?: string;
  error?: string;
}
interface OAuth {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    include_granted_scopes: boolean;
    callback: (response: TokenResponse) => void;
    error_callback: () => void;
  }): {requestAccessToken(): void};
  hasGrantedAllScopes(response: TokenResponse, ...scopes: string[]): boolean;
}
declare const google: {accounts: {oauth2: OAuth}};
const scopes = ['https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/spreadsheets'];
const client = document.querySelector<HTMLInputElement>('#client')!;
const deployment = document.querySelector<HTMLInputElement>('#deployment')!;
const login = document.querySelector<HTMLButtonElement>('#login')!;
const read = document.querySelector<HTMLButtonElement>('#read')!;
const write = document.querySelector<HTMLButtonElement>('#write')!;
const output = document.querySelector<HTMLOutputElement>('#status')!;
const allowed = import.meta.env.DEV
  ? ['127.0.0.1', 'localhost'].includes(location.hostname)
  : location.protocol === 'https:' && location.origin === import.meta.env.PROBE_ORIGIN;
if (!allowed) {
  output.value = '許可された検証用の URL から開いてください。';
  throw new Error('検証用の生成元が一致しません。');
}
login.disabled = false;
let token = '';
let revision: number | undefined;
let session = 0;
let pending: AbortController | undefined;

function controls(busy: boolean) {
  login.disabled = busy || !!token;
  deployment.disabled = client.disabled = login.disabled;
  read.disabled = busy || !token;
  write.disabled = read.disabled || revision === undefined;
}

function end(message: string) {
  session++;
  pending?.abort();
  token = '';
  revision = undefined;
  controls(false);
  output.value = message;
}
document.querySelector('#clear')!.addEventListener('click', () => {
  end('接続を終了しました。');
});
window.addEventListener('pagehide', () => end('再接続してください。'));

login.onclick = () => {
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client.value.trim()) ||
      !/^[\w-]+$/.test(deployment.value.trim())) {
    output.value = 'クライアント ID とデプロイ ID を確認してください。';
    return;
  }
  const current = ++session;
  controls(true);
  output.value = 'Google の認証を待っています。';
  const failed = () => {
    if (current === session) end('接続できませんでした。アカウントと許可範囲を確認してください。');
  };
  try {
    const oauth = google.accounts.oauth2;
    oauth.initTokenClient({
      client_id: client.value.trim(), scope: scopes.join(' '), include_granted_scopes: false,
      error_callback: failed,
      callback(response) {
        if (current !== session) return;
        if (!response.access_token || response.error || !oauth.hasGrantedAllScopes(response, ...scopes)) {
          failed();
          return;
        }
        token = response.access_token;
        void check(false);
      },
    }).requestAccessToken();
  } catch { failed(); }
};

class RevisionConflict extends Error {}
class AccountDenied extends Error {}

async function run(action: 'read' | 'write', signal: AbortSignal): Promise<number> {
  const url = 'https://script.googleapis.com/v1/scripts/' + encodeURIComponent(deployment.value.trim()) + ':run';
  const response = await fetch(url, {
    method: 'POST', cache: 'no-store', credentials: 'omit', redirect: 'error', signal,
    headers: {'Content-Type': 'application/json', Authorization: 'Bearer ' + token},
    body: JSON.stringify({
      function: 'checkConnection', devMode: false,
      parameters: [action === 'read' ? {action} : {action, revision}],
    }),
  });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const operation = await response.json();
  const result = operation?.response?.result;
  if (operation?.done === true && !operation.error && result?.ok === false &&
      result.message === '検証用の Google アカウントで開いてください。') {
    throw new AccountDenied();
  }
  // Only this explicit rejection from Probe.gs guarantees no write took place.
  if (action === 'write' && operation?.done === true && !operation.error &&
      result?.ok === false && result.message === '連番が変わりました。もう一度読み込んでください。') {
    throw new RevisionConflict();
  }
  if (operation?.done !== true || operation.error || result?.ok !== true ||
      !Number.isSafeInteger(result.revision) || result.revision < 0) {
    throw new Error('検証先の設定、アカウント、連番を確認してください。');
  }
  return result.revision;
}

async function check(update: boolean) {
  const current = session;
  const start = performance.now();
  const controller = new AbortController();
  pending = controller;
  const timeout = setTimeout(() => controller.abort(), 30000);
  controls(true);
  output.value = update ? '書き込みと再取得を確認中…' : '読み込み中…';
  try {
    if (update) {
      const written = await run('write', controller.signal);
      if (current !== session || written !== revision! + 1) throw new Error();
    }
    const value = await run('read', controller.signal);
    if (current !== session) return;
    if (update && value !== revision! + 1) throw new Error();
    revision = value;
    const elapsed = Math.round(performance.now() - start);
    output.value = (update ? '書き込み・再取得を確認' : '読み込みを確認') + '　連番 ' + value + '（' + elapsed + ' ms）';
    controls(false);
  } catch (error) {
    if (current !== session) return;
    if (error instanceof AccountDenied) {
      end('アカウントが一致しないためアクセスを拒否しました。検証用のアカウントで再接続してください。');
      return;
    }
    if (error instanceof RevisionConflict) {
      revision = undefined;
      output.value = '更新が競合したため保存しませんでした。「読み込み」で最新の連番を確認してください。';
      controls(false);
      return;
    }
    const code = error instanceof Error && /^HTTP \d+$/.test(error.message) ? error.message : '';
    end((update ? '保存結果は未確認です。' : '読み込めませんでした。') + code +
      ' アカウントと設定を確認し、再接続して連番を確認してください。');
  } finally {
    clearTimeout(timeout);
  }
}
read.onclick = () => void check(false);
write.onclick = () => void check(true);
export {};
