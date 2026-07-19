 # Verificador de Referências Bancárias

Protótipo funcional: site que lê ficheiros Excel (.xlsx/.xls) e PDF (com texto selecionável),
extrai referências bancárias e avisa quando uma referência já foi utilizada.

## Como executar

1. Certifique-se de ter o Node.js instalado (versão 16 ou superior).
2. Abra o terminal na pasta do projeto e instale as dependências:

   npm install

3. Inicie o servidor:

   npm start

4. Abra o navegador em: http://localhost:3000

## Como funciona

- **Excel**: procura automaticamente uma coluna chamada "referência", "referencia", "ref", "nib" ou
  "iban" (sem diferenciar maiúsculas/minúsculas). Se não encontrar, usa a primeira coluna.
- **PDF**: extrai todo o texto do documento, remove espaços (para juntar IBANs escritos em blocos)
  e procura o padrão de IBAN angolano: `AO` seguido de 23 dígitos (25 caracteres no total, ex:
  `AO06000600001234567890179`). Isto está no `server.js`, na constante `REGEX_REFERENCIA`.
- A cada ficheiro enviado, o sistema compara as referências encontradas com:
  1. As já registadas na base de dados (`data/referencias.json`)
  2. Repetições dentro do próprio ficheiro
- Só depois de confirmar (botão "Registar referências novas na base") é que as referências novas
  são gravadas permanentemente.

## Estrutura do projeto

```
verificador-referencias/
├── server.js              # Backend Express: parsing e verificação de duplicatas
├── package.json
├── data/
│   └── referencias.json   # "Base de dados" simples em JSON
├── uploads/                # Pasta temporária para ficheiros enviados
└── public/
    └── index.html          # Interface de upload e visualização
```

## Próximos passos sugeridos

- Trocar o armazenamento em JSON por um banco de dados real (PostgreSQL, MySQL ou SQLite) para
  produção — a lógica de verificação de duplicatas seria muito parecida, mas com uma consulta SQL
  e uma coluna `UNIQUE`.
- Ajustar o regex de extração de PDF conforme o formato exato das referências bancárias usadas.
- Adicionar autenticação de utilizadores, já que atualmente qualquer pessoa que aceda ao site pode
  registar/consultar referências.
- Suporte a PDFs digitalizados (imagem) usando OCR (ex: Tesseract), caso surjam esses casos.
