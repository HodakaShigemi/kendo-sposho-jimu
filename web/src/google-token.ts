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

export function requestToken(clientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error('Google に接続できませんでした。アカウントと許可範囲を確認してください。'));
    try {
      const oauth = google.accounts.oauth2;
      oauth.initTokenClient({
        client_id: clientId, scope: scopes.join(' '), include_granted_scopes: false,
        error_callback: fail,
        callback(response) {
          if (!response.access_token || response.error || !oauth.hasGrantedAllScopes(response, ...scopes)) {
            fail();
          } else resolve(response.access_token);
        },
      }).requestAccessToken();
    } catch {fail();}
  });
}
