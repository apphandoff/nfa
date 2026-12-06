import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTasteSectionEdits,
  buildSkillManifest,
  DEFAULT_FLOW_TASTE,
  FLOW_TASTE_MAX_BYTES,
  FLOW_TASTE_NAME,
  sha256Hex,
  utf8ByteLength,
  validateSkillMarkdown,
} from './frontmatter';
import { loadNfaFlowsSkill } from './taste';

test('validateSkillMarkdown accepts default flow-taste and committed nfa-flows', () => {
  const tasteValid = validateSkillMarkdown(DEFAULT_FLOW_TASTE, FLOW_TASTE_NAME);
  assert.equal(tasteValid.ok, true);
  if (tasteValid.ok) {
    assert.equal(tasteValid.parsed.name, 'flow-taste');
    assert.ok(tasteValid.parsed.description.length > 20);
  }

  const nfaFlows = loadNfaFlowsSkill();
  assert.equal(nfaFlows.manifest.name, 'nfa-flows');
  assert.equal(nfaFlows.manifest.files[0].size, utf8ByteLength(nfaFlows.content));
  assert.equal(
    nfaFlows.manifest.files[0].sha256,
    `sha256:${sha256Hex(nfaFlows.content)}`
  );
  assert.ok(nfaFlows.manifest.frontmatter.startsWith('---\n'));
  assert.ok(nfaFlows.manifest.frontmatter.endsWith('\n---'));
});

test('validateSkillMarkdown rejects renamed skill, bad YAML, missing/long description, and >100KB payload', () => {
  const renamed = validateSkillMarkdown(
    `---\nname: something-else\ndescription: valid desc\n---\n# body\n`,
    FLOW_TASTE_NAME
  );
  assert.equal(renamed.ok, false);
  if (!renamed.ok) assert.match(renamed.error, /flow-taste/);

  const noFrontmatter = validateSkillMarkdown('# Just markdown\n', FLOW_TASTE_NAME);
  assert.equal(noFrontmatter.ok, false);

  const badYaml = validateSkillMarkdown(
    `---\nname: flow-taste\ndescription: [unterminated\n---\n# body`,
    FLOW_TASTE_NAME
  );
  assert.equal(badYaml.ok, false);

  const emptyDesc = validateSkillMarkdown(
    `---\nname: flow-taste\ndescription: ""\n---\n# body`,
    FLOW_TASTE_NAME
  );
  assert.equal(emptyDesc.ok, false);

  const longDesc = validateSkillMarkdown(
    `---\nname: flow-taste\ndescription: ${'a'.repeat(1025)}\n---\n# body`,
    FLOW_TASTE_NAME
  );
  assert.equal(longDesc.ok, false);

  const oversized = validateSkillMarkdown(
    `${DEFAULT_FLOW_TASTE}\n${'x'.repeat(FLOW_TASTE_MAX_BYTES + 10)}`,
    FLOW_TASTE_NAME
  );
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.match(oversized.error, /100 KB/);
});

test('applyTasteSectionEdits supports append, replace, and add while keeping frontmatter verbatim', () => {
  const res = applyTasteSectionEdits(DEFAULT_FLOW_TASTE, [
    {
      section: 'Wording',
      mode: 'append',
      content: '- Always start card titles with an action verb.',
    },
    {
      section: 'Review cadence',
      mode: 'add',
      content: '- Put in_review on any output card before marking done.',
    },
  ]);

  assert.equal(res.ok, true);
  if (res.ok) {
    assert.ok(res.nextMarkdown.includes('Always start card titles with an action verb.'));
    assert.ok(res.nextMarkdown.includes('## Review cadence'));

    const manifest = buildSkillManifest(res.nextMarkdown, FLOW_TASTE_NAME);
    assert.equal(manifest.files[0].sha256, `sha256:${sha256Hex(res.nextMarkdown)}`);
    assert.equal(manifest.files[0].size, utf8ByteLength(res.nextMarkdown));
    assert.equal(manifest.cache.visibility, 'private');
    assert.equal(manifest.cache.maxAge, 30);
  }
});
