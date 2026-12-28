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

- **Força** registra carga, repetições, RPE ou RIR e duração opcional da isometria por série. O volume usa a carga informada, sem somar o peso corporal.
- **Apneia** mantém quatro recordes: estática seca e estática na água por tempo, dinâmica com e sem nadadeiras por distância. Os registros podem ser editados no Histórico e usados em gráficos e metas.
- **Gerenciar dados** permite editar e desativar exercícios, exportar o conteúdo para JSON e restaurar um backup. A restauração substitui o conteúdo local após confirmação.

A base pertence ao navegador e ao endereço em que o aplicativo foi aberto. Exporte um backup antes de limpar os dados do navegador ou migrar de endereço, navegador ou aparelho.


## Treino de força

Em **Força**, escolha **Push**, **Pull**, **Legs** ou **Core**, depois toque no exercício. Cada toque em **Salvar série** registra uma série no histórico e preenche a próxima com a última carga, repetições e RPE ou RIR. Ajuste os valores antes de salvar outra série. Use **Concluir exercício** para voltar aos exercícios da categoria. As fichas filtram os exercícios disponíveis nesses grupos.

No **Histórico**, as séries de força são agrupadas em semanas de segunda a domingo, numeradas desde a primeira semana registrada. Cada resumo mostra o total de séries, a divisão por movimento (Empurrada, Puxada, Pernas e Core), a divisão por musculatura e o detalhe por exercício. Em **Gerenciar dados**, configure uma ou mais musculaturas para cada exercício. Uma série entra no total de cada músculo selecionado, então os subtotais musculares se sobrepõem. As novas séries salvam uma cópia do grupo de movimento e das musculaturas; registros antigos usam a classificação atual do exercício.


## Planejamento de ciclo

Em **Plano**, ative um ciclo de cinco semanas com seis sessões sugeridas. A tela mostra a fase atual, os alvos do movimento principal, a divisão de cada dia e quantas séries do plano já foram registradas. Os registros iniciados pelo plano ficam vinculados ao ciclo, à semana e à sessão; o Histórico e os totais semanais continuam usando os dados reais executados. A semana 3 inclui singles e uma série back-off; a semana 4 inclui triplas e back-off. As sugestões para sessões secundárias e de volume podem ser ajustadas no registro. O peso corporal informado fica como referência do ciclo; no campo de carga de força, mantenha a convenção do app e informe o peso adicional.

## Sincronização privada

1. No GitHub, em **Settings → Developer settings → Personal access tokens → Fine-grained tokens**, crie um token para a conta **MG19-Coder**.
2. Em **Repository access**, selecione apenas **street-lifting-coder-log-sync**. Em **Repository permissions**, conceda **Contents: Read and write**.
3. Em **Gerenciar dados → Sincronização entre aparelhos**, cole um token refinado em cada aparelho. Você pode criar um token separado para cada um, o que permite revogar um aparelho individualmente.

A sincronização acontece quando o app está aberto e online, após salvar, quando a conexão volta e a cada minuto com a tela ativa. Os dados de aparelhos com históricos diferentes são combinados por identificador. Se o mesmo registro for editado nos dois aparelhos antes de sincronizar, a edição do aparelho que sincroniza por último prevalece. Quando uma edição concorre com uma exclusão, a exclusão prevalece.

O token fica no armazenamento local do navegador e é enviado ao GitHub pela API HTTPS. Ele não faz parte dos arquivos públicos ou dos backups. O repositório privado guarda versões anteriores do arquivo de sincronização no histórico de commits. Desconectar o aparelho remove o token desse navegador. Revogue um token no GitHub se precisar invalidá-lo.

Se uma versão anterior do app ainda estiver aberta depois da publicação, feche as abas e a PWA e abra o endereço novamente para carregar a atualização.
