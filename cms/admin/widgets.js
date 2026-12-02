// Widget custom Decap `ai-text`: textarea + „Rescrie (AI)”. Trimite textul la POST /api/cms/rewrite (T3) si arata
// propunerea ca TEXT (React il escapeaza; nu se scrie HTML), cu Accepta / Respinge. Exista doar in dist/admin (preview).
// Decap expune `window.h` (createElement) si `window.createClass` pentru widgeturi custom.
const MAX_CHARS = 4000;
const TIMEOUT_MS = 10_000;
const ENDPOINT = '/api/cms/rewrite';

const h = window.h;

const AiControl = window.createClass({
  getInitialState() {
    return { proposal: null, busy: false, error: null };
  },
  componentWillUnmount() {
    // Dupa demontare nu se mai face setState (cererea abortata ajunge in catch).
    this.unmounted = true;
    if (this.abort) this.abort.abort();
  },
  update(state) {
    if (!this.unmounted) this.setState(state);
  },
  async rewrite() {
    if (this.state.busy) return;
    const text = typeof this.props.value === 'string' ? this.props.value : '';
    if (text.trim() === '') return this.setState({ error: 'Scrie întâi textul de rescris.', proposal: null });
    if (text.length > MAX_CHARS) {
      return this.setState({ error: `Textul are ${text.length} de caractere; limita pentru rescriere este ${MAX_CHARS}.`, proposal: null });
    }
    this.setState({ busy: true, error: null, proposal: null });
    const abort = new AbortController();
    this.abort = abort;
    const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ text }),
        signal: abort.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      let data;
      try {
        data = await response.json();
      } catch {
        throw new Error('răspuns invalid (nu este JSON)');
      }
      if (data === null || typeof data !== 'object' || typeof data.text !== 'string') throw new Error('răspuns invalid (lipsește textul)');
      this.update({ proposal: data.text, busy: false });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'eroare necunoscută';
      this.update({ busy: false, error: abort.signal.aborted ? 'Cererea a depășit 10 secunde.' : `Rescrierea a eșuat (${reason}).` });
    } finally {
      clearTimeout(timer);
      if (this.abort === abort) this.abort = null;
    }
  },
  render() {
    const { value, onChange, forID, classNameWrapper } = this.props;
    const { proposal, busy, error } = this.state;
    return h(
      'div',
      { className: classNameWrapper },
      h('textarea', {
        id: forID,
        rows: 3,
        value: typeof value === 'string' ? value : '',
        onChange: (event) => onChange(event.target.value),
      }),
      h('button', { type: 'button', disabled: busy, onClick: () => this.rewrite() }, busy ? 'Se rescrie…' : 'Rescrie (AI)'),
      error && h('p', { role: 'alert' }, error),
      proposal !== null &&
        h(
          'div',
          null,
          h('strong', null, 'Propunere:'),
          h('p', null, proposal),
          h('button', { type: 'button', onClick: () => { onChange(proposal); this.setState({ proposal: null }); } }, 'Acceptă'),
          h('button', { type: 'button', onClick: () => this.setState({ proposal: null }) }, 'Respinge'),
        ),
    );
  },
});

const AiPreview = (props) => h('p', null, props.value);

window.CMS.registerWidget('ai-text', AiControl, AiPreview);
