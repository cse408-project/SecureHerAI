const ts = require("typescript");
const path = require("node:path");
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const { fileNames, options } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd());
const program = ts.createProgram(fileNames, options);
const checker = program.getTypeChecker();

// A short-circuit expression can pass an empty string or zero to a native View.
function canRenderText(expression) {
  const type = checker.getTypeAtLocation(expression);
  return (type.isUnion() ? type.types : [type]).some(item =>
    item.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike));
}

for (const file of program.getSourceFiles()) {
  const name = path.relative(process.cwd(), file.fileName).replaceAll("\\", "/");
  if (!/^(app|components|context|services|utils)\/.*\.tsx$/.test(name)) continue;
  function report(node) {
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
    console.error(name + ":" + line + " Wrap text in <Text> or use a boolean condition.");
    process.exitCode = 1;
  }
  function visit(node) {
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      const expr = node.expression;
      if (ts.isBinaryExpression(expr) && expr.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
          canRenderText(expr) && canRenderText(expr.left)) {
        report(expr);
      }
    }
    if (ts.isJsxElement(node) && /^(View|Panel|Pressable|ScrollView|SafetyScreen|Dialog|SafeAreaView)$/.test(node.openingElement.tagName.getText(file))) {
      for (const child of node.children) {
        if (ts.isJsxText(child) && (!/[\r\n]/.test(child.text) || child.text.trim())) report(child);
        if (ts.isJsxExpression(child) && child.expression && ts.isStringLiteralLike(child.expression)) report(child);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}
