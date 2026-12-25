import { Schema } from '@milkdown/kit/prose/model';
import { AllSelection, EditorState, NodeSelection } from '@milkdown/kit/prose/state';
import { expect, it } from 'vitest';
import { useUiStore } from '@/store/ui';
import { reportFormat } from './formatState';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'text*' },
    hr: { group: 'block' },
    text: {},
  },
  marks: { strong: {} },
});

it('shows a mark as on only for selected text that has it', () => {
  const doc = schema.node('doc', null, [
    schema.node('hr'),
    schema.node('paragraph', null, [schema.text('bold', [schema.mark('strong')])]),
  ]);
  const state = EditorState.create({ doc });
  reportFormat(state.apply(state.tr.setSelection(NodeSelection.create(doc, 0))));
  expect(useUiStore.getState().format.strong).toBe(false);
  reportFormat(state.apply(state.tr.setSelection(new AllSelection(doc))));
  expect(useUiStore.getState().format.strong).toBe(true);
});
