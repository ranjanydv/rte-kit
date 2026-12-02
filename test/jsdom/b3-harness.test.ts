import { undoDepth } from '@tiptap/pm/history';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEditor } from '../../src/editor/create';
import { presets } from '../../src/schema/presets';
import { typeText } from '../helpers/editor';

// B3, the save race, as a host contract. The harness mimics the admin article form: the editor value flows
// into the form on change, a submit saves a snapshot asynchronously, and form.reset(snapshot) runs after the
// await. The only package behaviour that makes this safe is that a disabled editor accepts no input and
// setValue of the snapshot is then an echo.

// What a browser does: a non-editable surface takes no input. Returns whether the text went in.
function userTypes(editor: ReturnType<typeof createEditor>['editor'], s: string): boolean {
  if (editor.view.dom.getAttribute('contenteditable') !== 'true') return false;
  typeText(editor, s);
  return true;
}

function harness(hostDisables: boolean) {
  const root = document.createElement('div');
  const form = document.createElement('form');
  document.body.append(form);
  form.append(root);
  const onChange = vi.fn();
  const instance = createEditor({ element: root, preset: presets.article, value: '<p>draft</p>', onChange });
  const form_ = { value: instance.getValue(), saved: '' as string };
  instance.editor.on('update', () => {
    form_.value = instance.getValue();
  });
  let resolveSave!: () => void;
  const pending = new Promise<void>((r) => (resolveSave = r));
  let snapshot = '';
  let validationFails = false;
  let afterSave: Promise<void> = Promise.resolve();

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    // The contract: disable before handleSubmit copies the values.
    if (hostDisables) instance.setEditable(false);
    snapshot = form_.value;
    if (validationFails) {
      instance.setEditable(true);
      return;
    }
    afterSave = pending.then(() => {
      // form.reset(values) pushes the submitted snapshot back into the editor
      instance.setValue(snapshot);
      form_.saved = snapshot;
    });
  });

  return {
    instance,
    onChange,
    submit: () => form.requestSubmit(),
    resolveSave: () => {
      resolveSave();
      return afterSave;
    },
    failValidation: () => (validationFails = true),
    cleanup() {
      instance.destroy();
      form.remove();
    },
  };
}

/** Runs the five steps and returns every invariant the run broke. */
async function race(hostDisables: boolean) {
  const broken: string[] = [];
  const h = harness(hostDisables);
  const { editor } = h.instance;
  const accepted: string[] = [];

  // 1. Type, then submit.
  if (userTypes(editor, ' text')) accepted.push(' text');
  h.submit();

  // 2. Try to type during the pending save.
  if (userTypes(editor, ' late')) accepted.push(' late');
  if (editor.isEditable) broken.push('the editor accepted input during the pending save');

  // 3. Resolve the save: the submitted snapshot goes back into the editor.
  const depthBefore = undoDepth(editor.state);
  await h.resolveSave();
  const text = editor.state.doc.textContent;
  for (const typed of accepted) if (!text.includes(typed)) broken.push(`typed text was lost: ${JSON.stringify(typed)}`);
  if (!text.startsWith('draft text')) broken.push('text typed before submit is missing');
  if (undoDepth(editor.state) !== depthBefore) broken.push('setValue added an undo step');
  h.cleanup();
  return broken;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('B3 save race (host contract)', () => {
  it('with the host disable, input during the save is rejected and nothing typed is lost', async () => {
    expect(await race(true)).toEqual([]);
  });

  it('step 5, the control: without the host disable the same run breaks the race invariants', async () => {
    const broken = await race(false);
    expect(broken).toContain('the editor accepted input during the pending save');
    expect(broken.some((b) => b.startsWith('typed text was lost'))).toBe(true);
  });

  it('after the save resolves, the snapshot is an echo: no dispatch and no emit', async () => {
    const h = harness(true);
    userTypes(h.instance.editor, ' text');
    const emitted = h.onChange.mock.calls.length;
    h.submit();
    const dispatch = vi.spyOn(h.instance.editor.view, 'dispatch');
    await h.resolveSave();
    expect(dispatch).not.toHaveBeenCalled();
    expect(h.onChange).toHaveBeenCalledTimes(emitted);
    expect(h.instance.getValue()).toBe('<p>draft text</p>');
    h.cleanup();
  });

  it('4. a validation failure re-enables the editor without an emit, and typing works again', () => {
    const h = harness(true);
    userTypes(h.instance.editor, ' text');
    const emitted = h.onChange.mock.calls.length;
    h.failValidation();
    h.submit();
    expect(h.instance.editor.isEditable).toBe(true);
    expect(h.onChange).toHaveBeenCalledTimes(emitted);
    expect(userTypes(h.instance.editor, '!')).toBe(true);
    expect(h.onChange).toHaveBeenCalledTimes(emitted + 1);
    h.cleanup();
  });
});
