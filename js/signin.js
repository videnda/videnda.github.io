// Google sign-in, used only to read the owner's list of subscriptions.
// If this breaks, everything else in the app keeps working.

const SCRIPT = 'https://accounts.google.com/gsi/client';
const SCOPE = 'https://www.googleapis.com/auth/youtube.readonly'; // may read, never change

let loading;

/** Load this ahead of time: browsers block sign-in windows that do not open directly on a tap. */
export function loadSignIn() {
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.onload = resolve;
    script.onerror = () => {
      loading = undefined; // allows another try
      script.remove();
      reject(new Error('Google sign-in could not be loaded. Check the connection or pause browser extensions for this site.'));
    };
    document.head.append(script);
  });
  return loading;
}

/** Opens Google's window. Call it directly from a tap, after loadSignIn. The access it returns is never stored. */
export function signIn(clientId) {
  return new Promise((resolve, reject) => {
    const { oauth2 } = window.google.accounts;
    oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      prompt: 'select_account',
      callback: (answer) => {
        if (answer.error) reject(new Error(explain(answer.error)));
        else if (!oauth2.hasGrantedAllScopes(answer, SCOPE)) reject(new Error('Access to your YouTube subscriptions was not allowed. Try again and accept the request.'));
        else resolve(answer.access_token);
      },
      error_callback: (error) => reject(new Error(explain(error.type))),
    }).requestAccessToken();
  });
}

function explain(code) {
  const messages = {
    popup_failed_to_open: 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.',
    popup_closed: "The sign-in window was closed before it finished. If it showed an error, note the error's name.",
    access_denied: 'Access was refused in the sign-in window.',
  };
  return messages[code] ?? `Sign-in failed (${code}).`;
}

/** Client IDs always end this way. A client secret or an API key does not. */
export const isClientId = (text) => /^[\w-]+\.apps\.googleusercontent\.com$/.test(text);
