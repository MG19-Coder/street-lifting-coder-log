# Street Lifting Coder Log

Diário pessoal de treino em português para celular e desktop. Registra Street Lifting, musculação, calistenia, corrida, natação, apneia e peso corporal. Inclui fichas, biblioteca de exercícios, evolução, metas e backup.

## Abrir no computador

Na pasta do projeto, execute este comando com Node.js:

```sh
node serve.mjs
```

Abra http://127.0.0.1:8000/ no navegador.

## Publicar no GitHub Pages

1. Crie o repositório `street-lifting-coder-log` e envie os arquivos desta pasta para a raiz da branch principal.
2. No repositório, abra **Settings → Pages**, configure a publicação pela branch principal, na pasta **/(root)**, e salve.
3. Abra o endereço HTTPS exibido pelo GitHub Pages. No celular, use a opção de instalar o app ou adicionar à tela inicial no menu do navegador.

O aplicativo usa HTML, CSS, JavaScript e IndexedDB. O service worker prepara o uso offline após o primeiro acesso online. Ao publicar alterações que afetem os arquivos listados em `sw.js`, incremente a versão do cache nesse arquivo.

## Registros e backups

- **Força** registra carga, repetições e RPE ou RIR opcional por série. O volume usa a carga informada, sem somar o peso corporal.
- **Apneia** mantém quatro recordes: estática seca e estática na água por tempo, dinâmica com e sem nadadeiras por distância. Os registros podem ser editados no Histórico e usados em gráficos e metas.
- **Gerenciar dados** permite editar e desativar exercícios, exportar o conteúdo para JSON e restaurar um backup. A restauração substitui o conteúdo local após confirmação.

A base pertence ao navegador e ao endereço em que o aplicativo foi aberto. Exporte um backup antes de limpar os dados do navegador ou migrar de endereço, navegador ou aparelho.

