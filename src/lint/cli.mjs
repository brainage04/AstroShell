#!/usr/bin/env node
import process from 'node:process';
import { lintProject } from './copyLint.mjs';

const FAILURE = 1;
const NONE = 0;
const USAGE_ERROR = 2;

let findings;
try {
  findings = await lintProject(process.cwd());
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exit(USAGE_ERROR);
}
for (const finding of findings) {
  process.stderr.write(`${finding.file}:${finding.line} ${finding.rule}: ${finding.message}\n  ${finding.text}\n`);
}
if (findings.length > NONE) {
  process.stderr.write(`\n${findings.length} copy finding(s). Cut the element, do not reword it.\n`);
  process.exit(FAILURE);
}
