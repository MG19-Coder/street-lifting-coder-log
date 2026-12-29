# Street Lifting Coder Log

Diário pessoal de treino em português para celular e desktop. O treinamento inclui força e apneia, com peso corporal registrado separadamente. A apneia aceita várias tentativas por sessão, com intervalos de descanso e recordes baseados na melhor tentativa. A apneia estática seca também tem cronômetro com duração e descanso definidos pelo usuário.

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

- **Força** registra carga, repetições, RPE ou RIR e duração opcional da isometria por série. O volume usa a carga informada, sem somar o peso corporal.
- **Apneia** mantém quatro recordes: estática seca e estática na água por tempo, dinâmica com e sem nadadeiras por distância. Os registros podem ser editados no Histórico e usados em gráficos e metas.
- **Gerenciar dados** permite editar e desativar exercícios, exportar o conteúdo para JSON e restaurar um backup. A restauração substitui o conteúdo local após confirmação.

A base pertence ao navegador e ao endereço em que o aplicativo foi aberto. Exporte um backup antes de limpar os dados do navegador ou migrar de endereço, navegador ou aparelho.


## Treino de força

Em **Força**, escolha **Push**, **Pull**, **Legs** ou **Core**, depois toque no exercício. Cada toque em **Salvar série** registra uma série no histórico e preenche a próxima com a última carga, repetições e RPE ou RIR. Ajuste os valores antes de salvar outra série. Use **Concluir exercício** para voltar aos exercícios da categoria. As fichas filtram os exercícios disponíveis nesses grupos. Os seletores mostram primeiro os exercícios usados ou criados mais recentemente.

Ao abrir o app, a aba **Treino** já mostra a periodização. A semana escolhida fica salva junto aos dados e reaparece na próxima abertura.

Em **Evolução**, escolha Puxada, Empurrada, Pernas ou Core e um exercício. O resumo mostra sessões, séries e volume no período, com o histórico e a evolução estimada de 1RM do exercício. Apneia e peso corporal ficam em uma seção recolhida.

Em **Metas**, cadastre alvos de 1RM por exercício, organizados por Puxada, Empurrada, Pernas e Core.

## Treino de apneia

Cada sessão pode ter várias séries, com tempo ou distância por série e ventilação/descanso. O recorde usa o melhor resultado da sessão. Na **apneia estática seca**, configure séries, duração da apneia e ventilação em minutos e segundos. O cronômetro mostra a preparação, a contagem da série e o descanso; os sinais sonoros podem ser desligados. Os tempos são definidos por você e não aumentam automaticamente.

No **Histórico**, as séries de força são agrupadas em semanas de segunda a domingo, numeradas desde a primeira semana registrada. Cada resumo mostra o total de séries, a divisão por movimento (Empurrada, Puxada, Pernas e Core), a divisão por musculatura e o detalhe por exercício. Em **Gerenciar dados**, configure uma ou mais musculaturas para cada exercício. Uma série entra no total de cada músculo selecionado, então os subtotais musculares se sobrepõem. As novas séries salvam uma cópia do grupo de movimento e das musculaturas; registros antigos usam a classificação atual do exercício.

## Sincronização privada

1. No GitHub, em **Settings → Developer settings → Personal access tokens → Fine-grained tokens**, crie um token para a conta **MG19-Coder**.
2. Em **Repository access**, selecione apenas **street-lifting-coder-log-sync**. Em **Repository permissions**, conceda **Contents: Read and write**.
3. Em **Gerenciar dados → Sincronização entre aparelhos**, cole um token refinado em cada aparelho. Você pode criar um token separado para cada um, o que permite revogar um aparelho individualmente.

A sincronização acontece quando o app está aberto e online, após salvar, quando a conexão volta e a cada minuto com a tela ativa. Os dados de aparelhos com históricos diferentes são combinados por identificador. Se o mesmo registro for editado nos dois aparelhos antes de sincronizar, a edição do aparelho que sincroniza por último prevalece. Quando uma edição concorre com uma exclusão, a exclusão prevalece.

O token fica no armazenamento local do navegador e é enviado ao GitHub pela API HTTPS. Ele não faz parte dos arquivos públicos ou dos backups. O repositório privado guarda versões anteriores do arquivo de sincronização no histórico de commits. Desconectar o aparelho remove o token desse navegador. Revogue um token no GitHub se precisar invalidá-lo.

Se uma versão anterior do app ainda estiver aberta depois da publicação, feche as abas e a PWA e abra o endereço novamente para carregar a atualização.
