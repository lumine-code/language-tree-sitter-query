const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const PACKAGE_NAME = "language-tree-sitter-query";
const PACKAGE_PATH = path.resolve(__dirname, "../..");
const FIXTURE_PATH = path.join(__dirname, "../../spec/fixtures", "sample.scm");

describe("Tree-sitter Query grammar", () => {
  let editor;
  let languageMode;

  beforeEach(async () => {
    await lumine.packages.activatePackage(PACKAGE_PATH);
  });

  afterEach(() => editor?.destroy());

  async function openQuery(text, filePath = "highlights.scm") {
    editor = await lumine.workspace.open(filePath);
    if (text != null) editor.setText(text);
    languageMode = editor.getBuffer().getLanguageMode();
    await languageMode.ready;
    return editor;
  }

  async function setText(text) {
    editor.setText(text);
    await languageMode.atTransactionEnd();
  }

  function scopesAt(row, text, occurrence = 0) {
    const line = editor.lineTextForBufferRow(row);
    let column = -1;
    for (let index = 0; index <= occurrence; index++) {
      column = line.indexOf(text, column + 1);
    }
    assert.notEqual(column, -1, `Cannot find ${text} on row ${row + 1}`);
    return editor.scopeDescriptorForBufferPosition([row, column]).getScopesArray();
  }

  async function insertNewline() {
    editor.getLastSelection().insertText("\n", {
      autoIndent: true,
      autoIndentNewline: true,
    });
    await languageMode.atTransactionEnd();
  }

  it("selects and parses the grammar for an scm file", async () => {
    await openQuery(null, FIXTURE_PATH);

    assert.equal(editor.getGrammar().name, "Tree-sitter Query");
    assert.equal(editor.getGrammar().scopeName, "source.scm");
    assert.equal(editor.getGrammar().packageName, PACKAGE_NAME);
    assert.equal(languageMode.tree.rootNode.hasError, false);
  });

  it("checks real highlighting assertions in the fixture", async () => {
    await runGrammarTests(FIXTURE_PATH, /;/);
    editor = lumine.workspace.getActiveTextEditor();
    const assertions = normalizeTreeSitterTextData(editor, /;/);
    assert.ok(assertions.length > 25);
  });

  it("distinguishes nodes, fields and capture markers", async () => {
    await openQuery("(call_expression function: (identifier) @function)");

    assert.ok(scopesAt(0, "call_expression").includes("constant.language.capture.scm"));
    assert.ok(scopesAt(0, "function:").includes("entity.other.attribute-name.scm"));
    assert.ok(scopesAt(0, ":").includes("storage.modifier.field.scm"));
    assert.ok(scopesAt(0, "identifier").includes("constant.language.capture.scm"));
    assert.ok(scopesAt(0, "@").includes("punctuation.definition.variable.scm"));
    assert.ok(scopesAt(0, "function", 1).includes("variable.other.capture.scm"));
    assert.ok(!scopesAt(0, "function", 1).includes("entity.other.attribute-name.scm"));
  });

  it("spans predicate markers while preserving parameters and escapes", async () => {
    await openQuery(
      '((identifier) @name\n  (#match? @name "^[A-Z]+\\?$"))\n' +
        "((comment) @comment\n  (#set! capture.final true))",
    );

    for (const token of ["#", "match", "?"]) {
      assert.ok(scopesAt(1, token).includes("keyword.other.special-method.scm"));
    }
    for (const token of ["#", "set", "!"]) {
      assert.ok(scopesAt(3, token).includes("keyword.other.special-method.scm"));
    }
    assert.ok(scopesAt(1, "name").includes("variable.other.capture.scm"));
    assert.ok(!scopesAt(1, "name").includes("keyword.other.special-method.scm"));
    assert.ok(scopesAt(1, "^[A-Z]").includes("string.quoted.double.scm"));
    assert.ok(scopesAt(1, "\\?").includes("constant.character.escape.scm"));
    assert.ok(!scopesAt(3, "capture.final").includes("keyword.other.special-method.scm"));
  });

  it("keeps comments out of field and predicate scopes", async () => {
    await openQuery(
      '(; predicate explanation\n #match? @name "x")\n' +
        "(node field ; field explanation\n : (identifier))",
    );

    assert.equal(languageMode.tree.rootNode.hasError, false);
    for (const token of ["#", "match", "?"]) {
      assert.ok(scopesAt(1, token).includes("keyword.other.special-method.scm"));
    }
    assert.ok(scopesAt(2, "field", 0).includes("entity.other.attribute-name.scm"));
    assert.ok(scopesAt(3, ":").includes("storage.modifier.field.scm"));
    assert.ok(scopesAt(3, ":").includes("entity.other.attribute-name.scm"));

    for (const row of [0, 2]) {
      const scopes = scopesAt(row, "explanation");
      assert.ok(scopes.includes("comment.line.semicolon.scm"));
      assert.ok(!scopes.includes("keyword.other.special-method.scm"));
      assert.ok(!scopes.includes("storage.modifier.field.scm"));
      assert.ok(!scopes.includes("entity.other.attribute-name.scm"));
    }
  });

  it("highlights anonymous node strings and escaped delimiters", async () => {
    await openQuery([String.raw`"\"" @quote`, '"" @empty', String.raw`"\n" @newline`].join("\n"));

    assert.equal(languageMode.tree.rootNode.hasError, false);
    assert.ok(scopesAt(0, '\\"').includes("constant.character.escape.scm"));
    assert.ok(scopesAt(0, '"').includes("string.quoted.double.scm"));
    assert.ok(scopesAt(1, '"', 0).includes("string.quoted.double.scm"));
    assert.ok(scopesAt(1, '"', 1).includes("string.quoted.double.scm"));
    assert.ok(scopesAt(2, "\\n").includes("constant.character.escape.scm"));
  });

  it("highlights alternations, anchors and each quantifier", async () => {
    await openQuery(
      "[(identifier) (string)] @value\n" +
        "(arguments . (identifier)+ .)\n(identifier)?\n(string)*",
    );

    assert.equal(languageMode.tree.rootNode.hasError, false);
    assert.ok(scopesAt(0, "[").includes("punctuation.section.brackets.begin.scm"));
    assert.ok(scopesAt(0, "]").includes("punctuation.section.brackets.end.scm"));
    assert.ok(scopesAt(0, "(").includes("punctuation.section.parens.begin.scm"));
    assert.ok(scopesAt(0, ")").includes("punctuation.section.parens.end.scm"));
    assert.ok(scopesAt(1, ".", 0).includes("keyword.operator.anchor.scm"));
    assert.ok(scopesAt(1, ".", 1).includes("keyword.operator.anchor.scm"));
    assert.ok(scopesAt(1, "+").includes("keyword.operator.quantifier.scm"));
    assert.ok(scopesAt(2, "?").includes("keyword.operator.quantifier.scm"));
    assert.ok(scopesAt(3, "*").includes("keyword.operator.quantifier.scm"));
  });

  it("parses supertypes, negated fields, wildcards and missing nodes", async () => {
    await openQuery(
      "(expression/binary_expression) @operation\n" +
        "(function_definition !type_parameters)\n(_) @wildcard\n" +
        '(MISSING identifier) @missing\n(MISSING ";") @delimiter',
    );

    assert.equal(languageMode.tree.rootNode.hasError, false);
    assert.ok(scopesAt(0, "binary_expression").includes("constant.language.capture.scm"));
    assert.ok(scopesAt(1, "!").includes("keyword.operator.negation.scm"));
    assert.ok(scopesAt(2, "_").includes("constant.language.capture.wildcard.scm"));
    assert.ok(scopesAt(3, "MISSING").includes("keyword.other.missing.scm"));
    assert.ok(scopesAt(4, "MISSING").includes("keyword.other.missing.scm"));
    assert.ok(scopesAt(4, '";"').includes("string.quoted.double.scm"));
  });

  it("keeps semicolons inside strings out of comment scopes", async () => {
    await openQuery('";" @semicolon ; a trailing comment');

    assert.ok(scopesAt(0, ";", 0).includes("string.quoted.double.scm"));
    assert.ok(!scopesAt(0, ";", 0).includes("comment.line.semicolon.scm"));
    assert.ok(scopesAt(0, ";", 1).includes("punctuation.definition.comment.scm"));
    assert.ok(scopesAt(0, "trailing").includes("comment.line.semicolon.scm"));
    assert.ok(!scopesAt(0, "trailing").includes("punctuation.definition.comment.scm"));
  });

  it("marks malformed query syntax and recovers after an edit", async () => {
    await openQuery("(identifier) @value $");

    assert.equal(languageMode.tree.rootNode.hasError, true);
    assert.ok(scopesAt(0, "$").includes("invalid.illegal.scm"));

    await setText("(identifier) @value");
    assert.equal(languageMode.tree.rootNode.hasError, false);
    assert.ok(scopesAt(0, "value").includes("variable.other.capture.scm"));
  });

  it("folds a grouped pattern while leaving its closing delimiter and capture visible", async () => {
    await openQuery('((identifier) @name\n  (#match? @name "^[A-Z]+$")) @constant');
    editor.displayLayer.reset({ foldCharacter: "…" });

    assert.equal(editor.isFoldableAtBufferRow(0), true);
    editor.foldBufferRow(0);
    assert.equal(editor.displayLayer.getText(), "((identifier) @name…) @constant");
    editor.unfoldAll();
    assert.equal(editor.lineTextForBufferRow(1), '  (#match? @name "^[A-Z]+$")) @constant');
  });

  it("folds multiline named nodes and alternations", async () => {
    await openQuery("(call_expression\n  function: (identifier) @function) @call");
    editor.displayLayer.reset({ foldCharacter: "…" });
    editor.foldBufferRow(0);
    assert.equal(editor.displayLayer.getText(), "(call_expression…) @call");

    await setText("[\n  (identifier)\n  (string)\n] @value");
    editor.unfoldAll();
    assert.equal(editor.isFoldableAtBufferRow(0), true);
    editor.foldBufferRow(0);
    assert.equal(editor.displayLayer.getText(), "[…\n] @value");
  });

  it("does not fold single-line patterns or comments", async () => {
    await openQuery("(identifier) @name\n; an explanation\n(string) @value");

    assert.equal(editor.isFoldableAtBufferRow(0), false);
    assert.equal(editor.isFoldableAtBufferRow(1), false);
    assert.equal(editor.isFoldableAtBufferRow(2), false);
  });

  it("indents new lines inside parentheses and alternations", async () => {
    await openQuery("");
    editor.setTabLength(2);
    editor.setSoftTabs(true);

    for (const text of ["(call_expression", "["]) {
      await setText(text);
      editor.setCursorBufferPosition([0, Infinity]);
      await insertNewline();
      assert.equal(editor.lineTextForBufferRow(1), "  ");
    }

    await setText("(call_expression\n  arguments: (arguments");
    editor.setCursorBufferPosition([1, Infinity]);
    await insertNewline();
    assert.equal(editor.lineTextForBufferRow(2), "    ");
  });

  it("returns to the enclosing indent after closing parentheses", async () => {
    await openQuery("(call_expression\n  function: (identifier) @name\n  )");
    editor.setTabLength(2);
    editor.setSoftTabs(true);
    editor.setCursorBufferPosition([2, Infinity]);
    await insertNewline();

    assert.equal(editor.lineTextForBufferRow(3), "");
  });

  it("dedents a closing alternation bracket as it is typed", async () => {
    await openQuery("[\n  (identifier)\n  ");
    editor.setTabLength(2);
    editor.setSoftTabs(true);
    editor.setCursorBufferPosition([2, Infinity]);
    editor.getLastSelection().insertText("]", {
      autoIndent: true,
      autoDecreaseIndent: true,
    });
    await languageMode.atTransactionEnd();

    assert.equal(editor.lineTextForBufferRow(2), "]");
  });

  it("exposes capture names as variable definitions to symbol consumers", async () => {
    await openQuery(
      '(identifier) @name\n((string) @value (#match? @value "x"))\n' +
        '(comment) @comment.line\n"+" @operator',
    );

    const groups = await editor.getGrammarQueryCaptureGroups("tagsQuery");
    const group = groups.find(({ grammar }) => grammar === editor.getGrammar());
    assert.notEqual(group, undefined);
    assert.deepEqual(
      group.captures.filter(({ name }) => name === "name").map(({ node }) => node.text),
      ["name", "value", "comment.line", "operator"],
    );
    assert.deepEqual(
      group.captures
        .filter(({ name }) => name === "definition.variable")
        .map(({ node }) => node.text),
      ["@name", "@value", "@comment.line", "@operator"],
    );

    await setText("(identifier) @renamed");
    const updatedGroups = await editor.getGrammarQueryCaptureGroups("tagsQuery");
    const updatedGroup = updatedGroups.find(({ grammar }) => grammar === editor.getGrammar());
    assert.deepEqual(
      updatedGroup.captures.filter(({ name }) => name === "name").map(({ node }) => node.text),
      ["renamed"],
    );
  });

  it("registers a working grammar from the new package generation after unload", async () => {
    const previousGrammar = lumine.grammars.grammarForScopeName("source.scm");
    await lumine.packages.unloadPackage(PACKAGE_NAME);
    assert.equal(lumine.grammars.grammarForScopeName("source.scm"), undefined);

    const currentPackage = await lumine.packages.activatePackage(PACKAGE_PATH);
    const currentGrammar = lumine.grammars.grammarForScopeName("source.scm");
    assert.notEqual(currentGrammar, previousGrammar);
    assert.ok(currentPackage.grammars.includes(currentGrammar));

    await openQuery("(identifier) @reloaded");
    assert.equal(editor.getGrammar(), currentGrammar);
    assert.equal(languageMode.tree.rootNode.hasError, false);
    assert.ok(scopesAt(0, "reloaded").includes("variable.other.capture.scm"));
  });
});
