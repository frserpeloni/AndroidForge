# Estado da integração local

## Implementado nesta etapa

- Conexões SQLite fechadas em todas as operações, com commit e rollback explícitos.
- Migração compatível do histórico antigo para incluir estado da mensagem (`pending`, `complete`, `error`).
- Mensagens do usuário preservadas com estado de erro quando o núcleo falha.
- Lista de conversas recentes carregada pela interface e reabertura de conversas persistidas.
- Testes adicionais para gravação, reabertura e falha do núcleo.

- API FastAPI separada da interface.
- Bind previsto exclusivamente em `127.0.0.1:8765`.
- Health check.
- Endpoint de catálogo de modelos sem declarar motores disponíveis.
- Persistência SQLite isolada em `~/.sermax-platform/platform.sqlite3`.
- Histórico de conversas próprio da Plataforma.
- Adaptador de chamada ao núcleo existente por importação tardia.
- Bloqueio global para serializar chamadas ao núcleo compartilhado.
- Proteção de origem local e validação de entrada.
- Inicializador Windows e testes unitários básicos.

## Limites e riscos ainda abertos

- O backend é executado no GitHub Actions em Python 3.12, 3.14 e Windows. Isso não equivale à execução no computador do usuário.
- Dependências e compatibilidade com Python 3.14 precisam ser verificadas.
- O smoke test passou a importar o núcleo real no CI, sem iniciar modelo e com a memória redirecionada para diretório temporário. A execução de uma conversa com OpenJarvis/Ollama real continua pendente.
- O núcleo mantém variáveis globais de sessão e memória persistente. A API reconstrói a sessão temporária a partir das mensagens da conversa selecionada, substitui `core.sessao` durante a chamada e restaura a sessão original em `finally`. `CHAT_LOCK` serializa chamadas ao núcleo. O teste `test_chat_reconstructs_only_the_requested_conversation_history` verifica que o contexto de uma conversa não recebe mensagens de outra. A memória persistente `historico` do núcleo continua compartilhada entre conversas e deve ser tratada como memória pessoal global do usuário. A integração permanece local e single-user; não há isolamento entre identidades de usuários.
- O núcleo existente também grava memória segundo suas regras atuais. A interface não oferece edição ou exclusão dessa memória.
- A autenticação de usuário e acesso remoto estão fora desta etapa. A API não deve ser exposta à rede.
- O gerenciador de tarefas persistentes em SQLite foi implementado na branch de prontidão, com API, interface e testes. Não há execução automática/em segundo plano, streaming de tokens, anexos, sincronização Android nem publicação pública.

## Validação necessária

1. Instalar dependências em ambiente isolado.
2. Rodar os testes unitários.
3. Verificar health check.
4. Confirmar falha clara quando o núcleo não estiver disponível.
5. Confirmar importação do núcleo sem alterar seus arquivos.
6. Enviar mensagem de teste autorizada e conferir resposta real do motor local.
7. Reiniciar serviço e conferir persistência SQLite.
8. Confirmar que o serviço permanece limitado a loopback.

Os testes automatizados da API foram executados com sucesso no GitHub Actions em Python 3.12 e 3.14, no commit `15842233ce8a8a19f3e724445fd9402adfa40180`. A validação em Linux não substitui os testes no Windows nem comprova a integração com o núcleo real. Permanecem pendentes os itens 4 a 8 da lista acima no ambiente de destino, além da validação de dependências do núcleo.

## Validação adicional em 22/11/2026

No GitHub Actions, execução [#21](https://github.com/frserpeloni/AndroidForge/actions/runs/45031088484), commit `e60978f385d5f858f0ea9e1735870483f8febb6b`:

- Os cinco jobs do workflow SERMAX Platform CI terminaram com sucesso.
- O job `windows-validation` executou em `windows-latest`.
- Os três testes de `backend/test_instance_lock.py` passaram no Windows, incluindo tentativa de aquisição por processo independente.
- Os mesmos três testes passaram em Linux nos jobs Python 3.12 e 3.14.
- Os testes de API, integração de streaming com o núcleo real sob dependências simuladas, importação do núcleo, launcher, interface e instalador passaram nos jobs correspondentes.
- Esta execução comprova os testes automatizados nesses runners. Não comprova ainda uma conversa real com Ollama/OpenJarvis no computador de destino, nem a instalação e operação contínua no Windows do usuário.

A branch isolada permanece sem merge. O servidor central `backend/server.py` não foi alterado nesta etapa.


## Validação de isolamento de conversas em 22/11/2026

Execução [#23](https://github.com/frserpeloni/AndroidForge/actions/runs/45032874969), commit `be695223477dbf59212e32392a1d5399a6cc5b8e`:

- Os cinco jobs do workflow passaram: Python 3.12, Python 3.14, Windows, verificação JavaScript e testes de interação da interface.
- O novo teste `test_chat_reconstructs_only_the_requested_conversation_history` passou no runner Windows e nos dois ambientes Python Linux. Ele prepara duas conversas com históricos diferentes e verifica que o núcleo recebe somente o histórico da conversa solicitada.
- A validação Windows também executou os testes de streaming e persistência da API.
- A execução comprova o isolamento do contexto reconstruído nos testes automatizados. Não comprova a operação com Ollama/OpenJarvis real no computador de destino.

A execução [#24](https://github.com/frserpeloni/AndroidForge/actions/runs/45032879598), commit `4aaa02be6b87089c17e6c0c38ef3f65e338e43e9`, repetiu os cinco jobs e todos passaram.

O workflow foi ajustado para disparar em pull requests cujo branch-base é `sermax-platform-windows-autostart-20261120`. A branch de desenvolvimento permanece isolada e o PR #27 continua sem merge.


## Acesso por Android e outros dispositivos da rede local

**Estado atual: bloqueado por segurança, sem implementação de acesso remoto.**

- O launcher inicia a API em `127.0.0.1:8765`.
- O middleware da API aceita somente clientes com endereço IP de loopback e cabeçalhos Host/Origin locais.
- O CORS permite somente `http://127.0.0.1:8765` e `http://localhost:8765`.
- A interface usa URLs relativas, então ela acompanha a origem do navegador, mas isso não remove as restrições do servidor.
- Não há autenticação, pareamento de dispositivos, gestão de sessões de usuário ou TLS configurado para acesso pela rede.

Consequência: a Plataforma atual atende o navegador no próprio PC. Um celular Android ou outro computador não consegue acessar o serviço pela rede local. Isso ainda não atende ao requisito de clientes em vários dispositivos ligados a um cérebro central.

Não alterar o bind para `0.0.0.0`, não remover o middleware e não liberar portas no firewall como solução improvisada. A etapa de acesso entre dispositivos exige desenho e implementação próprios de autenticação/pareamento, credenciais revogáveis, transporte protegido, política de origem, limites de sessão, firewall e testes de acesso autorizado e negado. Até concluir esses controles, manter a API restrita ao loopback.

## Proposta técnica: acesso seguro por dispositivos da rede local

**Estado: desenho proposto. Nenhuma porta de rede foi aberta e nenhuma autenticação remota foi implementada.**

### Objetivo e limite de confiança

O computador Windows permanece como único servidor e único processo proprietário do núcleo MAX, da memória e do banco da Plataforma. Navegadores e Android funcionam como clientes. Um cliente nunca recebe acesso direto ao sistema de arquivos, ao SQLite ou ao processo Ollama.

A primeira versão de rede deve atender somente à LAN privada configurada pelo operador. Não deve publicar a API na internet nem criar encaminhamento automático de portas.

### Fluxo de ativação proposto

1. O servidor inicia fechado para clientes de rede, mantendo o acesso local atual.
2. O operador abre a função de pareamento no próprio PC.
3. A Plataforma gera um código aleatório de uso único, com validade curta e limite de tentativas. O código é exibido localmente como QR e texto.
4. O Android informa o código e solicita pareamento.
5. O PC exige aprovação explícita do operador, identifica o dispositivo e emite uma credencial individual.
6. A credencial fica vinculada ao dispositivo, armazenada no servidor somente em formato protegido por hash, com data de emissão, último uso e estado de revogação.
7. O operador consulta os dispositivos autorizados e revoga cada credencial individualmente.

O código de pareamento não é uma senha permanente e não concede acesso antes da aprovação local.

### Transporte e fronteira de rede

- HTTPS obrigatório para todo acesso pela LAN.
- Certificado do servidor emitido por uma autoridade local controlada pelo PC, com procedimento explícito de confiança no dispositivo cliente. Não aceitar certificado inválido silenciosamente.
- Bind restrito às interfaces privadas selecionadas pelo operador. Nunca usar exposição indiscriminada em todas as interfaces como padrão.
- Firewall do Windows limitado ao perfil privado e à porta configurada. Não criar regra para perfil público.
- Rejeitar conexões fora da sub-rede autorizada, além da autenticação. A sub-rede é uma barreira complementar, não substitui credenciais.
- Manter CORS com lista explícita de origens HTTPS autorizadas. Validar Host, Origin e proteção CSRF nos endpoints que alteram dados.
- Não permitir acesso remoto a endpoints administrativos, diagnóstico sensível ou operações locais sem política específica.

### Identidade, sessão e autorização

- Credencial aleatória independente por dispositivo, com escopo mínimo e revogação imediata.
- Tokens nunca aparecem em logs, URLs, mensagens de erro ou telemetria.
- Sessões curtas, renovação controlada e proteção contra repetição de requisições.
- Limites de tentativas de pareamento e autenticação, tamanho de requisições e conexões simultâneas.
- Toda requisição remota é associada a um dispositivo autorizado.
- A primeira versão continua single-user: pareamento identifica dispositivos do mesmo proprietário, não cria contas independentes nem promete isolamento multiusuário.
- Memória persistente global do núcleo permanece compartilhada entre conversas. Não declarar isolamento entre pessoas enquanto essa arquitetura não for alterada e testada.

### Critérios obrigatórios de aceite

1. Cliente não pareado recebe negação e não acessa dados.
2. Código expirado, reutilizado ou incorreto é recusado.
3. Aprovação no PC habilita somente o dispositivo solicitado.
4. Revogação bloqueia imediatamente novas requisições desse dispositivo.
5. Origem web não autorizada e requisição CSRF são recusadas.
6. Certificado ausente, inválido ou incompatível impede conexão segura.
7. Perfil público do Windows não recebe regra de entrada.
8. Limites de tentativas, payload e conexões são testados.
9. Acesso local em 127.0.0.1 continua funcionando sem pareamento.
10. Testes positivos e negativos rodam no Windows CI e em navegador Android real antes de declarar compatibilidade.

### Sequência de implementação após aprovação do desenho

1. Implementar serviço de identidade de dispositivo e armazenamento de credenciais revogáveis, sem abrir a rede.
2. Implementar fluxo de pareamento local e testes unitários.
3. Implementar autenticação por requisição, proteção CSRF, política de origem e limites.
4. Implementar HTTPS e gestão do certificado local.
5. Adicionar configuração explícita de interface privada e regra de firewall restrita.
6. Executar testes de segurança automatizados no Windows.
7. Homologar pareamento, conexão, revogação e reconexão em Android físico.
8. Somente então habilitar a opção de acesso LAN na interface.

**Bloqueio de segurança:** não alterar o bind atual, middleware, CORS ou firewall antes de concluir os critérios de aceite e aprovar a sequência. Esta seção documenta uma proposta, não uma implementação nem uma autorização para expor a API.



## Validação CI #723, 22/11/2026

Execução [#723](https://github.com/frserpeloni/AndroidForge/actions/runs/45036208580), commit `4571a1416e198edfe221d72389b2905bb5a0b7fe`:

- Os cinco jobs terminaram com sucesso: backend Python 3.12, backend Python 3.14, frontend-check, frontend-interaction e windows-validation.
- O runner Windows concluiu os testes de backend, streaming, anexos, integração controlada com o núcleo, tarefas persistentes, memória somente leitura, diagnóstico de motores, importação do núcleo, restauração de sessão, interface, segurança do instalador, construtor de pacote, launcher, lock de instância, política de inicialização automática e sintaxe.
- Os jobs Python 3.12 e 3.14 também concluíram todos os testes previstos.
- O resultado comprova a suíte automatizada nos runners do GitHub Actions. Não comprova inferência real com Ollama/OpenJarvis no computador de destino, homologação Android pela LAN, instalação em `C:\\SERMAX` ou operação contínua no PC do usuário.
- O arquivo `SERMAX-Platform/backend/server.py` permanece byte a byte idêntico à branch-base, blob SHA `238d764b7a761baee421cc2d36e64be533fb6d5d`.
- PR #27 permanece aberta em Draft, sem merge. A branch `main` não foi alterada.

**Próximo bloqueio de arquitetura:** acesso LAN segue somente documentado. A API continua em loopback. Não abrir portas, alterar bind, CORS ou middleware sem aprovação específica do desenho e dos critérios de segurança. O workflow de agentes não foi executado por esta atualização documental; o resultado #723 corresponde ao CI da Plataforma.


## Validação CI #726 e #727, 22/11/2026

Execução [#726](https://github.com/frserpeloni/AndroidForge/actions/runs/45037048650), commit `7f28987ef5db6b8dd7dd7b3ec2f5d6b662045702`:
- Os cinco jobs terminaram com sucesso: backend Python 3.12, backend Python 3.14, frontend-check, frontend-interaction e windows-validation.
- O runner Windows concluiu a suíte de API, streaming, anexos, integração controlada com o núcleo, tarefas persistentes, memória, diagnóstico dos motores, importação do núcleo, restauração de sessão, interface, segurança do instalador, construtor de pacote, launcher, lock de instância, política de inicialização automática e sintaxe.

Execução [#727](https://github.com/frserpeloni/AndroidForge/actions/runs/45037117096), commit `30a3f7dfb6ff64d8e0654dac9fbc23f590b4ca9c`:
- Os mesmos cinco jobs terminaram com sucesso.
- O runner dos agentes recebeu uma instrução adicional que proíbe mudanças de bind, middleware, CORS, autenticação, pareamento, TLS, firewall e políticas de rede enquanto o acesso LAN não tiver aprovação específica.
- O teste CI comprova que a suíte da Plataforma continua passando após a inclusão dessa proteção. Não comprova execução efetiva da equipe de agentes.

A PR #27 continua aberta em Draft, sem merge. A branch `main` permanece intocada. O servidor central `backend/server.py` conserva o blob SHA `238d764b7a761baee421cc2d36e64be533fb6d5d`, idêntico à branch-base.

**Limites ainda pendentes:** a equipe de agentes não tem execução confirmada nesta etapa; o acesso Android/LAN permanece bloqueado; não há inferência real Ollama/OpenJarvis comprovada no PC de destino; não há instalador novo homologado.


## Execução da equipe de agentes #22 e auditoria da proposta, 22/11/2026

Workflow [SERMAX Platform Development Agents #22](https://github.com/frserpeloni/AndroidForge/actions/runs/45039518167), disparado no commit `aeab596f396c6ebf691731030cf1d0e215075798`:
- OpenJarvis foi instalado no runner Linux.
- Contrato Groq: 2 testes aprovados.
- Workspace isolado: 10 testes aprovados.
- A equipe executou os papéis Analista, Pesquisador, Programador e Testador.
- A tarefa terminou com status `completed`; o workflow terminou com sucesso.
- O commit gerado pelo agente foi `6b3e0b8f309cbf2d7193b9035ed64f00dd388191`.

**Ressalva de auditoria:** a proposta do Programador listava dois arquivos, mas a aplicação registrou somente `backend/instance_lock.py`. O Testador retornou PASS apesar dessa divergência. O commit inicial também truncava o arquivo de lock Windows antes de adquirir o bloqueio, operação que foi considerada insegura e corrigida na revisão. Portanto, o PASS do agente não foi aceito como prova suficiente da proposta completa.

## Correção auditada do lock e CI #731 a #733, 22/11/2026

Na branch isolada `sermax-platform-agent-scope-20261122`:
- O lock foi corrigido para não truncar o arquivo antes de adquirir a exclusividade Windows.
- A compatibilidade com entrada `str` foi mantida convertendo o argumento para `Path`.
- Foi acrescentado o teste `test_lock_accepts_string_data_directory` em `SERMAX-Platform/tests/test_instance_lock.py`.
- O arquivo `SERMAX-Platform/backend/server.py` permaneceu idêntico à branch-base, blob SHA `238d764b7a761baee421cc2d36e64be533fb6d5d`.

Execuções CI:
- [#731](https://github.com/frserpeloni/AndroidForge/actions/runs/45040434714), commit `2d5a98cbdf7d0fa9212b1c197eb41df6e69fb75c`, cinco jobs aprovados.
- [#732](https://github.com/frserpeloni/AndroidForge/actions/runs/45040438731), mesmo commit, cinco jobs aprovados.
- [#733](https://github.com/frserpeloni/AndroidForge/actions/runs/45040442593), commit `951f313b88d3c33ce33a543b9934bb5a8fbc908b`, cinco jobs aprovados.

No runner Windows do CI #733, os três testes de lock foram executados e passaram, incluindo exclusividade entre processos independentes. Os jobs de backend Python 3.12 e 3.14 e os dois jobs de frontend também passaram.

**Limites:** a validação Windows ocorreu em runner hospedado pelo GitHub, não no PC físico do usuário. Não comprova inferência real com Ollama/OpenJarvis no PC de destino, instalação em `C:\\SERMAX`, acesso Android pela LAN ou instalador pronto.

PR #27 permanece aberta em Draft, sem merge. A branch `main` não foi alterada. O acesso LAN continua bloqueado até aprovação específica do desenho de segurança.


## Revisão do contrato de aprovação de pareamento, 23/11/2026

- O parâmetro booleano `approved=True` foi removido de `complete_pairing()`. Ele permitia que o próprio chamador declarasse uma aprovação sem demonstrar sua origem.
- A função agora exige `approval_verifier`, um callback interno injetado pelo servidor. O callback recebe o identificador do dispositivo e o código de pareamento e precisa retornar exatamente `True`.
- A função rejeita ausência de verificador, booleanos e respostas diferentes de `True`. Exceções do verificador interrompem a emissão e mantêm o código sem consumo.
- Contrato de integração: o callback deverá consultar um estado de aprovação gerado exclusivamente pela UI administrativa local no PC central. O endpoint remoto nunca deverá aceitar callback, booleano, campo `approved` ou resultado de aprovação enviado pelo cliente.
- Os testes foram adaptados e incluem recusa sem callback, rejeição de booleano, aprovação negada, exceção do verificador e continuidade do código quando a aprovação falha.
- Commits desta correção: `fdab4edbb12f0a662ea7159810052d95da89976f` (módulo) e `b711b2f2808fc51403d9d110d52bc767739241a9` (testes).
- O workflow já contém o passo de testes de pareamento em Linux e Windows. A consulta disponível de execuções/status ainda não retornou execução associada a esse commit. Portanto, testes CI permanecem **não confirmados**.
- O callback ainda não está conectado a uma UI administrativa real. A fronteira de confiança depende dessa integração futura e de sua revisão. Esta alteração remove a aprovação booleana controlada pelo chamador, mas não habilita pareamento remoto.
- Nenhuma alteração em `server.py`, bind, middleware, CORS, TLS, firewall, Terminal, memória, `C:\\SERMAX`, backups ou `main`. PR #27 permanece em Draft e sem merge.


## Correção do fechamento SQLite e CI #782, 24/11/2026

- O teste `test_hash_is_stored_not_plaintext` mantinha uma conexão SQLite aberta após o bloco `with sqlite3.connect(...)`. Esse gerenciador encerra a transação, mas não garante o fechamento da conexão.
- O teste foi corrigido para usar `contextlib.closing(sqlite3.connect(...))`, garantindo `conn.close()` antes da limpeza do diretório temporário.
- Commit: `dd7be36e862d4eaadbddb533093d8e5a733c97f1`.
- Execução [CI #782](https://github.com/frserpeloni/AndroidForge/actions/runs/45431292204): os cinco jobs passaram, incluindo `windows-validation`, backend Python 3.12, backend Python 3.14, frontend-check e frontend-interaction.
- O erro `PermissionError: [WinError 32]` não voltou a ocorrer nessa execução.

### Limites e próximos bloqueios

- O CI confirma a suíte automatizada no runner Windows do GitHub, não no PC físico do operador.
- `backend/server.py` permanece fora das alterações desta PR. A API continua restrita a `127.0.0.1:8765`; o acesso pelo Android ainda não está implementado.
- O serviço de pareamento ainda não está integrado à API nem a uma UI administrativa local real.
- `complete_pairing()` executa `approval_verifier` dentro de uma transação `BEGIN IMMEDIATE`. Um verificador que consultar a mesma base SQLite pode provocar bloqueio. Antes da integração, definir um fluxo de aprovação sem reentrada na mesma conexão e sem janela TOCTOU.
- Próximas etapas: desenhar e testar o ciclo de aprovação local; integrar autenticação por dispositivo à API em etapa isolada; revisar sessões, CSRF, Host/Origin, rate limits e auditoria; só depois implementar transporte remoto HTTPS por conexão de saída/relay seguro.
- Não alterar bind, middleware, CORS, TLS, firewall ou expor portas nesta etapa. Não liberar acesso remoto antes dos testes de segurança e homologação Android.
- PR #27 permanece aberta em Draft e sem merge. A branch `main), `C:\\SERMAX`, Terminal, memória e backups permanecem preservados.

## Pareamento de dispositivos: revisão do contrato de aprovação, 24/11/2026

**Estado: revisão de projeto. Não integrado à API, não habilita rede e não altera o servidor central.**

A inspeção de `backend/lan_security.py` confirmou que `complete_pairing()` executa `approval_verifier(device, code)` dentro de uma transação `BEGIN IMMEDIATE`. Esse callback não deve consultar a mesma base SQLite: uma segunda conexão pode aguardar o bloqueio mantido pela primeira até ocorrer timeout. Também não é seguro mover a consulta para fora da transação sem um mecanismo de reserva, pois duas requisições concorrentes poderiam validar a mesma aprovação ou consumir o mesmo código.

### Contrato exigido para a próxima implementação

1. **Reserva atômica:** abrir transação curta, validar código, dispositivo, expiração e tentativas; gerar um identificador aleatório de reserva e registrar a reserva com prazo curto. A operação deve impedir que outro consumidor reserve o mesmo código.
2. **Verificação fora do SQLite:** encerrar a transação antes de consultar a aprovação. O verificador deve consultar exclusivamente um estado de aprovação originado pela interface administrativa local. Dados enviados pelo cliente remoto nunca são prova de aprovação.
3. **Vínculo da aprovação:** a aprovação precisa estar vinculada ao dispositivo, ao código e ao identificador exato da reserva. Uma aprovação genérica para o dispositivo não atende ao contrato.
4. **Consumo atômico:** abrir nova transação curta e confirmar que a reserva ainda existe, pertence ao mesmo dispositivo, não expirou e mantém o mesmo identificador. Só então emitir a credencial, consumir o código e remover a reserva na mesma transação.
5. **Falha fechada:** recusa, timeout, exceção, reserva expirada, código consumido ou identificador divergente não emitem credencial. A limpeza de reservas vencidas não pode apagar uma reserva ativa.
6. **Concorrência:** duas solicitações simultâneas para o mesmo código devem resultar em no máximo uma reserva válida e uma credencial. A aprovação não pode ser reaproveitada para outra reserva.
7. **Recuperação:** queda do processo entre reserva e confirmação deve deixar uma reserva temporária que expire automaticamente. Nenhuma credencial é emitida antes da confirmação final.
8. **Auditoria:** registrar eventos e identificadores não secretos. Nunca registrar código de pareamento, credencial, token de aprovação ou segredo de assinatura.

### Critérios de teste antes da integração

- Duas threads tentam reservar o mesmo código simultaneamente.
- A aprovação local é recusada, indisponível ou lança exceção.
- A reserva expira enquanto a aprovação está pendente.
- O código é consumido, revogado ou substituído antes da confirmação final.
- Uma aprovação emitida para outro dispositivo, código ou reserva é rejeitada.
- O processo falha depois da reserva e antes da confirmação.
- A transação de aprovação não chama SQLite nem depende de uma conexão SQLite aberta.
- Migração de bancos existentes, inclusive credenciais antigas com `expires_at=0`, mantém comportamento de falha fechada.
- A credencial só aparece uma vez, após commit confirmado, e o armazenamento continua contendo somente hash e salt.

### Decisão pendente

Antes de codificar, definir o mecanismo concreto de aprovação local e seu ciclo de vida. A opção preferida é um ticket de aprovação de uso único, vinculado à reserva e validável sem reentrar na base SQLite; o consumo do ticket precisa ser atômico com a emissão da credencial ou, em caso de falha, exigir nova aprovação. Não adotar callback booleano como prova suficiente.

Até essa decisão e os testes correspondentes, `complete_pairing()` permanece um componente isolado de pesquisa, sem integração com `backend/server.py`. A API continua em loopback. Nenhuma porta, regra de firewall, CORS, TLS ou middleware foi alterada.

## Implementação isolada do pareamento em duas fases, 24/11/2026

A branch de desenvolvimento substituiu o callback de aprovação executado dentro de `BEGIN IMMEDIATE` por um fluxo explícito em três operações:

- `reserve_pairing()`: valida o código, aplica limite de tentativas e cria uma reserva exclusiva com prazo curto.
- `approve_pairing_locally()`: registra aprovação vinculada ao identificador da reserva e ao dispositivo. A camada de servidor deve chamar esta função exclusivamente após ação explícita na administração local do PC.
- `finalize_pairing()`: em uma única transação, valida reserva, código e aprovação, emite a credencial, consome a aprovação e remove a reserva e o código.

A credencial continua armazenada como PBKDF2-HMAC-SHA256 com salt aleatório. A aprovação não é recebida do cliente remoto e não existe callback externo dentro da transação de emissão. Reservas expiradas e suas aprovações associadas são removidas pela limpeza.

Testes adicionados cobrem reserva concorrente, finalização concorrente, aprovação vinculada a dispositivo e reserva, rejeição sem aprovação, expiração, replay, revogação, troca de credencial, hash persistido e migração de credenciais antigas com `expires_at=0` em modo fail-closed.

**Limites atuais:** as funções estão isoladas no módulo e ainda não foram conectadas a uma UI administrativa local nem à API. A separação de responsabilidade é um contrato de módulo, não uma barreira de autorização de processo: a futura integração deve garantir que nenhum endpoint remoto invoque `approve_pairing_locally()`. A API permanece em loopback; não há acesso Android, túnel, TLS remoto ou exposição de portas nesta entrega.

A validação automatizada do novo fluxo está pendente do CI do commit mais recente. Não considerar homologado até todos os jobs terminarem com sucesso e a revisão dos resultados ser concluída.



## Correção de integridade referencial do pareamento, 25/11/2026

- A auditoria identificou que as tabelas pairing_reservations e local_pairing_approvals declaravam chaves estrangeiras, mas a conexão SQLite do módulo não habilitava PRAGMA foreign_keys=ON.
- O módulo agora ativa a verificação de chaves estrangeiras em cada conexão, antes de executar operações.
- Teste adicional confirma que a configuração está ativa e que reservas sem código correspondente e aprovações sem reserva são rejeitadas pelo SQLite.
- Commits: cb0af1a31b1af5a0da9cd754927883f55323f6c8 (módulo) e e2222619183c1d8cec12e88eb4be3ff359d73cab (teste).
- CI após os commits ainda precisa ser consultado. A alteração permanece isolada na branch da PR #27.
- Isso corrige integridade referencial no armazenamento do pareamento. Não integra o módulo à API, não cria UI local de aprovação, não habilita autenticação HTTP e não libera acesso externo.
- A API continua restrita a 127.0.0.1:8765. Nenhum túnel foi iniciado e nenhum endereço público foi emitido.


## CI #804 e decisão preliminar de transporte público, 27/11/2026

### CI #804

- Commit validado: `a0ffdeb62fb4d9d1a5eca6cd526f265eeb3ea3cc`.
- Execução: https://github.com/frserpeloni/AndroidForge/actions/runs/45662814393
- Resultado: cinco jobs concluídos com sucesso: `windows-validation`, backend Python 3.12, backend Python 3.14, `frontend-check` e `frontend-interaction`.
- O job Windows executou os testes de segurança de pareamento.
- Isso comprova a suíte automatizada nos runners do GitHub. Não comprova autenticação integrada à API, acesso público, funcionamento no PC físico ou teste Android.

### Decisão preliminar de transporte

Foi documentada em `ADR-REMOTE-001-TRANSPORTE-HTTPS.md` a escolha preliminar do Tailscale Funnel como candidato para publicar a SERMAX por HTTPS, sem alteração do roteador e sem exigir Tailscale nos dispositivos clientes.

A documentação oficial consultada informa que o Funnel fornece URL pública HTTPS `*.ts.net`, acessível por navegadores fora do tailnet, com relay e túnel criptografado. Também informa que o serviço fica acessível a qualquer pessoa que conheça a URL, que há limites de largura de banda e que a funcionalidade está em beta. Portanto, URL não será tratada como autenticação.

### Estado operacional confirmado pelo operador

- Tailscale 1.104.7 instalado no PC central.
- Serviço Windows Tailscale em estado `Running`.
- Login do computador `DESKTOP-O5P60K0` concluído na conta Tailscale do operador.
- IP privado exibido pelo CLI: `100.80.74.116`.
- O usuário esclareceu que não quer instalar Tailscale no Android ou em outros clientes. Esses dispositivos devem acessar pelo navegador via URL pública HTTPS.
- Nenhum comando Funnel foi executado. Nenhuma URL pública existe neste momento.
- A API continua em `127.0.0.1:8765`, sem autenticação HTTP integrada.
- O módulo de pareamento permanece isolado, sem UI administrativa local.

### Próxima sequência técnica

1. Projetar e implementar autenticação HTTP por dispositivo, sem abrir a rede.
2. Implementar UI administrativa local para aprovar pareamento, inacessível por requisições remotas.
3. Integrar revogação, expiração, rate limiting, proteção Host/Origin/CSRF, limites de payload e auditoria.
4. Criar testes positivos e negativos para todas as rotas protegidas.
5. Validar a API autenticada no Windows CI.
6. Só então configurar Funnel para encaminhar HTTPS público à API local em loopback e testar com navegador externo/Android.
7. Emitir a URL somente após o teste externo confirmar a resposta esperada e a autenticação negar clientes não autorizados.

A decisão de transporte não autoriza exposição imediata. Não executar Funnel nem alterar bind, middleware, CORS ou firewall antes dos gates. PR #27 permanece aberta em Draft e sem merge. `main`, `C:\\SERMAX`, Terminal, memória e backups permanecem preservados.


## Atualização de integração HTTP e acesso remoto, 01/12/2026

Esta seção atualiza o estado operacional descrito nas entradas históricas anteriores. Os registros datados de 27/11 e anteriores permanecem como histórico, mas não representam o estado atual da branch.

### Implementado e integrado na branch da PR #27

- O módulo de identidade de dispositivos está integrado ao middleware HTTP de `backend/server.py` por meio de `authenticate_device_headers()`.
- Rotas de pareamento foram conectadas à API: reserva e finalização remotas, criação/listagem/aprovação local de pareamentos e revogação local de dispositivos.
- A credencial do dispositivo é entregue em cookies `Secure`, `HttpOnly` e `SameSite=Strict`; o segredo não é retornado no JSON da resposta.
- As rotas de dados remotas exigem identidade e credencial válidas. As rotas administrativas sob `/api/local/` são bloqueadas no caminho remoto.
- O middleware exige flag explícita de acesso remoto, Host público exato, proxy em lista confiável, indicação HTTPS e Origin exata nas operações mutáveis.
- Limites por dispositivo, concorrência, payload e auditoria sem credenciais estão integrados ao caminho remoto.
- A API continua com bind em loopback. O acesso remoto permanece desligado por padrão.

### Validação automatizada no commit atual

Commit: `79d1da105bf47bb3068aa7e8ea7c29cdbae3ad2b`.

Em 01/12/2026, os workflows associados ao SHA concluíram com sucesso:
- SERMAX Platform CI, execução #978 (push), cinco jobs aprovados: frontend-interaction, windows-validation, backend Python 3.12, frontend-check e backend Python 3.14.
- SERMAX Platform CI, execução #979 (pull request), os mesmos cinco jobs aprovados.
- SERMAX Homologation Package, execução #12 (push), job de empacotamento aprovado.

O artefato `SERMAX-HOMOLOGACAO` foi gerado para esse SHA, ID `15490120874`, tamanho 102.141 bytes, SHA-256 `56ea1a8cd321169c19e84ad1f27a923021966b69145fc1f83101f7bdc1c3f4b6`, com expiração em 15/12/2026. O pacote não é instalador comercial e não habilita acesso remoto.

### Pendências que impedem a ativação pública

1. Não existe ainda uma interface gráfica administrativa local para o operador gerir pareamentos e dispositivos; as rotas administrativas locais existem no backend.
2. O contrato real de cabeçalhos e endereço do proxy do Tailscale Funnel ainda não foi verificado no Windows físico. Os testes atuais simulam o proxy e não comprovam os cabeçalhos entregues pelo serviço real.
3. Não foi feito teste de acesso externo em navegador Android ou em rede diferente da rede do servidor.
4. O Funnel não foi ativado, não há URL pública emitida e a flag `SERMAX_REMOTE_ACCESS_ENABLED` permanece desativada.
5. O avatar binário original aprovado do MAX ainda não está no repositório. O documento `assets/IDENTIDADE-VISUAL-MAX-OFICIAL.md` registra os hashes e as regras, mas não substitui os arquivos de imagem.
6. A homologação do pacote no Windows físico do operador continua pendente.

### Regras mantidas

Não ativar Funnel, não alterar bind, firewall ou configuração de rede como atalho. Não declarar acesso remoto operacional antes dos testes reais e da revisão dos gates. Não fazer merge, retirar Draft ou publicar release. Não alterar `main`, `C:\\SERMAX`, Terminal, memória pessoal, backups ou Drive Connect.
