// The "Video effects" part of the settings panel: pick one of your effects or a
// built-in to start from, edit its GLSL, and save it, as a new effect or over
// one of yours. Saving also switches your video to it.

import { ShaderCompileError } from '../media/shaderSource.ts';
import { SHADER_TEMPLATES } from '../media/shaderTemplates.ts';
import { checkShaderSource } from '../media/shaderVideo.ts';
import { isBuiltInEffect, MAX_EFFECT_NAME, type SavedEffect } from '../media/videoEffects.ts';
import { useHuddleUi, usePreferences } from './context.ts';

const INDENT = '  ';

/** Tab indents instead of leaving the editor; ⌘/Ctrl+Enter applies. */
function handleEditorKeys(event: React.KeyboardEvent<HTMLTextAreaElement>, onApply: () => void): void {
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault();
    onApply();
    return;
  }
  if (event.key !== 'Tab' || event.shiftKey) return;
  event.preventDefault();
  const editor = event.currentTarget;
  // execCommand keeps the browser's undo history, unlike setting `value`.
  if (!editor.ownerDocument.execCommand('insertText', false, INDENT))
    editor.setRangeText(INDENT, editor.selectionStart, editor.selectionEnd, 'end');
}

/** Line numbers beside the code, so "Error (line 12)" is easy to find. */
function CodeEditor({
  value,
  onChange,
  onApply,
}: {
  value: string;
  onChange: (value: string) => void;
  onApply: () => void;
}) {
  const gutterRef = React.useRef<HTMLPreElement>(null);
  const lineCount = value.split('\n').length;
  const numbers = Array.from({ length: lineCount }, (_unused, index) => index + 1).join('\n');
  return (
    <div className="sbh-code">
      <pre className="sbh-code-gutter" ref={gutterRef} aria-hidden="true">
        {numbers}
      </pre>
      <textarea
        className="sbh-code-text"
        value={value}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        wrap="off"
        aria-label="Shader code (GLSL)"
        onChange={(event) => onChange(event.currentTarget.value)}
        onKeyDown={(event) => handleEditorKeys(event, onApply)}
        onScroll={(event) => {
          if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
        }}
      />
    </div>
  );
}

const BUILT_IN_PREFIX = 'builtin:';

interface Editable {
  id: string;
  name: string;
  source: string;
}

/** Your effects and every built-in (the blank one too), as starting points. */
function editables(saved: readonly SavedEffect[]): Editable[] {
  return [
    ...saved,
    ...SHADER_TEMPLATES.map((template) => ({
      id: `${BUILT_IN_PREFIX}${template.id}`,
      name: template.name,
      source: template.source,
    })),
  ];
}

const copyName = (effect: Editable) => (isBuiltInEffect(effect.id) ? `${effect.name} copy` : effect.name);

export function ShaderEditor({
  onControlError,
  error: controlError,
}: {
  error: string;
  onControlError: (prefix: string, error: unknown) => void;
}) {
  const { call, effectDrafts, document: uiDocument } = useHuddleUi();
  const preferences = usePreferences();
  const all = editables(preferences.effects);
  const initial = all.find((effect) => effect.id === preferences.effectId) ?? all[0];
  const [editingId, setEditingId] = React.useState(initial.id);
  const editing = all.find((effect) => effect.id === editingId) ?? all[0];
  const builtIn = isBuiltInEffect(editing.id);
  const [name, setName] = React.useState(effectDrafts.get(initial.id)?.name ?? copyName(initial));
  const [draft, setDraft] = React.useState(effectDrafts.get(initial.id)?.source ?? initial.source);
  const [errors, setErrors] = React.useState<string[]>([]);
  const [status, setStatus] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const dirty = draft !== editing.source || (!builtIn && name.trim() !== editing.name);
  const id = React.useId();

  const open = (next: Editable) => {
    setEditingId(next.id);
    setName(effectDrafts.get(next.id)?.name ?? copyName(next));
    setDraft(effectDrafts.get(next.id)?.source ?? next.source);
    setErrors([]);
    setStatus('');
  };
  const save = async (asNew: boolean) => {
    const problems = checkShaderSource(draft);
    setErrors(problems);
    setStatus('');
    if (problems.length) return;
    setSaving(true);
    try {
      if (asNew || builtIn) {
        const newId = await call.saveNewEffect(name, draft);
        const saved = call.preferences.get().effects.find((effect) => effect.id === newId);
        setEditingId(newId);
        if (saved) setName(saved.name);
      } else {
        await call.saveEffect(editing.id, name, draft);
        const saved = call.preferences.get().effects.find((effect) => effect.id === editing.id);
        if (saved) setName(saved.name);
      }
      effectDrafts.delete(editing.id);
      setStatus(call.state.get().cameraOn ? 'Saved. Your video uses it now.' : 'Saved, and picked for your video.');
    } catch (error) {
      if (error instanceof ShaderCompileError) setErrors(error.lines);
      else onControlError("Couldn't save the effect", error);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!uiDocument.defaultView?.confirm(`Delete “${editing.name}”?`)) return;
    try {
      await call.removeEffect(editing.id);
      effectDrafts.delete(editing.id);
      open(editables(call.preferences.get().effects)[0]);
    } catch (error) {
      onControlError("Couldn't delete the effect", error);
    }
  };

  return (
    <div className="sbh-settings sbh-editor">
      <nav aria-label="Video effects">
        <button
          type="button"
          aria-current={editing.id === 'builtin:blank'}
          disabled={saving}
          onClick={() => open(all[all.length - 1])}
        >
          + New effect
        </button>
        {['Your effects', 'Built in'].map((group, i) =>
          !i && !preferences.effects.length ? null : (
            <React.Fragment key={group}>
              <h3>{group}</h3>
              {all
                .filter((e) => isBuiltInEffect(e.id) === !!i && e.id !== 'builtin:blank')
                .map((e) => (
                  <button
                    type="button"
                    key={e.id}
                    disabled={saving}
                    aria-current={editing.id === e.id}
                    onClick={() => open(e)}
                  >
                    <i data-effect={e.id} />
                    {e.name}
                    {effectDrafts.has(e.id) ? ' •' : ''}
                  </button>
                ))}
            </React.Fragment>
          ),
        )}
      </nav>
      <section className="sbh-settings-body">
        {controlError && <span role="alert">{controlError}</span>}
        <div className="sbh-effect-fields">
          <label className="sbh-settings-field">
            <span>Effect</span>
            <select
              className="sbh-select"
              value={editing.id}
              onChange={(event) => {
                const next = all.find((effect) => effect.id === event.currentTarget.value);
                if (next) open(next);
              }}
            >
              {preferences.effects.length > 0 && (
                <optgroup label="Your effects">
                  {preferences.effects.map((effect) => (
                    <option key={effect.id} value={effect.id}>
                      {effect.name}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Built-in">
                {all
                  .filter((effect) => isBuiltInEffect(effect.id))
                  .map((effect) => (
                    <option key={effect.id} value={effect.id}>
                      {effect.name}
                    </option>
                  ))}
              </optgroup>
            </select>
          </label>
          <label className="sbh-settings-field">
            <span>Name</span>
            <input
              className="sbh-select"
              value={name}
              maxLength={MAX_EFFECT_NAME}
              aria-describedby={builtIn ? `${id}-copy` : undefined}
              onChange={(event) => {
                effectDrafts.set(editing.id, { name: event.currentTarget.value, source: draft });
                setName(event.currentTarget.value);
                setStatus('');
              }}
            />
          </label>
        </div>
        {builtIn && (
          <p id={`${id}-copy`} className="sbh-hint">
            Saving a built-in effect creates your own copy.
          </p>
        )}
        <p className="sbh-hint">
          Use <code>camera(uv)</code> to read your camera with the background applied.
        </p>
        <CodeEditor
          value={draft}
          onChange={(value) => {
            effectDrafts.set(editing.id, { name, source: value });
            setDraft(value);
            setStatus('');
          }}
          onApply={() => void save(false)}
        />
        {errors.length > 0 && (
          <pre className="sbh-code-errors" role="alert">
            {errors.join('\n')}
          </pre>
        )}
        <div className="sbh-settings-row">
          <span className="sbh-hint" role="status">
            {status || (dirty ? 'Unsaved changes' : '')}
          </span>
          <span className="sbh-effect-actions">
            {!builtIn && (
              <button type="button" className="sbh-text-button" disabled={saving} onClick={() => void remove()}>
                Delete
              </button>
            )}
            {!builtIn && (
              <button type="button" className="sbh-text-button" disabled={saving} onClick={() => void save(true)}>
                Save as new
              </button>
            )}
            <button
              type="button"
              className="sbh-text-button"
              title="⌘/Ctrl+Enter"
              disabled={saving || (!builtIn && !dirty && errors.length === 0)}
              onClick={() => void save(false)}
            >
              {builtIn ? 'Save as new' : 'Save'}
            </button>
          </span>
        </div>
      </section>
    </div>
  );
}
