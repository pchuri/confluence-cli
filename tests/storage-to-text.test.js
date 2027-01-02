const { execFileSync } = require('child_process');
const path = require('path');
const MockAdapter = require('axios-mock-adapter');
const ConfluenceClient = require('../lib/confluence-client');

const CLI = path.resolve(__dirname, '../bin/index.js');

const macro = (name, body, parameters = '') =>
  `<ac:structured-macro ac:name="${name}" ac:schema-version="1">${parameters}<ac:plain-text-body>${body}</ac:plain-text-body></ac:structured-macro>`;

describe('storage → text keeps code and noformat bodies', () => {
  const client = new ConfluenceClient({ domain: 'test.atlassian.net', token: 'test-token' });
  const text = (storage) => client.formatCommentBody(storage, 'text');

  test.each(['noformat', 'code'])('%s body keeps its line breaks and spacing', (name) => {
    const tree = 'repository\n+- org\n|  +- myproj\n|  |  \\- myproj-1.0.jar';
    expect(text(`<p>Layout:</p>${macro(name, `<![CDATA[${tree}]]>`)}<p>end</p>`))
      .toBe(`Layout:\n\n${tree}\n\nend`);
  });

  test('markup, entities and a split CDATA section stay literal', () => {
    const body = '<![CDATA[<goal>&lt;</ac:plain-text-body> a[b[0]]]]><![CDATA[> 1]]>';
    expect(text(macro('noformat', body))).toBe('<goal>&lt;</ac:plain-text-body> a[b[0]]> 1');
  });

  test('comments and processing instructions beside the body are left out', () => {
    const body = '<!-- internal note --><?editor state?><![CDATA[mvn install]]> -X';
    expect(text(macro('noformat', body))).toBe('mvn install -X');
  });

  test('a long command is not wrapped', () => {
    const command = 'mvn help:describe -Dplugin=org.apache.maven.plugins:maven-antrun-plugin -Ddetail=true -Dgoal=run';
    expect(text(macro('noformat', `<![CDATA[${command}]]>`))).toBe(command);
  });

  test('macros inside a rich-text macro are kept', () => {
    const storage = `<ac:structured-macro ac:name="info"><ac:rich-text-body><p>Run:</p>${macro('noformat', '<![CDATA[mvn install]]>')}</ac:rich-text-body></ac:structured-macro>`;
    expect(text(storage)).toBe('Run:\n\nmvn install');
  });

  test('the source of an html macro stays out of the text', () => {
    expect(text(`<p>a</p>${macro('html', '<![CDATA[<style>p{}</style>]]>')}`)).toBe('a');
  });

  test('read prints the body', async () => {
    const mock = new MockAdapter(client.client);
    mock.onGet(/\/content\/123|\/pages\/123/).reply(200, {
      id: '123', body: { storage: { value: `<p>Run:</p>${macro('noformat', '<![CDATA[mvn install]]>')}` } },
    });
    await expect(client.readPage('123', 'text')).resolves.toBe('Run:\n\nmvn install');
  });

  test('convert prints the body', () => {
    const output = execFileSync(
      process.execPath,
      [CLI, 'convert', '--input-format', 'storage', '--output-format', 'text'],
      { encoding: 'utf8', timeout: 10000, input: `<p>Run:</p>${macro('noformat', '<![CDATA[mvn install]]>')}` },
    );
    expect(output).toBe('Run:\n\nmvn install');
  });
});
