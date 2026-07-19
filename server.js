const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx');
const pdfParse = require('pdf-parse');

const app = express();
const PORT = process.env.PORT || 3000;

const DB_PATH = path.join(__dirname, 'data', 'referencias.json');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({ dest: UPLOAD_DIR });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Utilidades da "base de dados" (arquivo JSON) ----------

function lerBaseDeDados() {
  try {
    const conteudo = fs.readFileSync(DB_PATH, 'utf-8');
    return JSON.parse(conteudo || '[]');
  } catch (err) {
    return [];
  }
}

function salvarBaseDeDados(lista) {
  fs.writeFileSync(DB_PATH, JSON.stringify(lista, null, 2), 'utf-8');
}

// ---------- Extração de referências ----------

// IBAN de Angola: começa com "AO", seguido de 23 dígitos (25 caracteres no total).
// Ex: AO06000600001234567890179
// No PDF/Excel, o IBAN às vezes aparece com espaços entre blocos (AO06 0006 0000 ...),
// por isso removemos espaços do texto antes de aplicar o regex.
const REGEX_REFERENCIA = /\bAO\d{23}\b/gi;

function normalizar(referencia) {
  return String(referencia).trim().replace(/\s+/g, '').toUpperCase();
}

function extrairDoExcel(filePath) {
  const workbook = XLSX.readFile(filePath);
  const primeiraAba = workbook.SheetNames[0];
  const planilha = workbook.Sheets[primeiraAba];
  const linhas = XLSX.utils.sheet_to_json(planilha, { defval: '' });

  if (linhas.length === 0) return [];

  // Tenta encontrar uma coluna que pareça ser "referência"
  const colunas = Object.keys(linhas[0]);
  const colunaReferencia = colunas.find((c) =>
    /refer[eê]ncia|referencia|ref\b|nib|iban/i.test(c)
  );

  const referencias = [];

  linhas.forEach((linha, index) => {
    let valor;
    if (colunaReferencia) {
      valor = linha[colunaReferencia];
    } else {
      // fallback: usa a primeira coluna
      valor = linha[colunas[0]];
    }
    if (valor !== undefined && valor !== '') {
      referencias.push({
        referencia: normalizar(valor),
        origem: `linha ${index + 2}`, // +2 porque a linha 1 é o cabeçalho
      });
    }
  });

  return referencias;
}

async function extrairDoPDF(filePath) {
  const buffer = fs.readFileSync(filePath);
  const dados = await pdfParse(buffer);
  // Remove espaços/quebras de linha para não perder IBANs escritos em blocos
  // (ex: "AO06 0006 0000 1234 5678 9017 9" -> "AO0600060000123456789179")
  const texto = dados.text.replace(/\s+/g, '');

  const encontrados = texto.match(REGEX_REFERENCIA) || [];

  return encontrados.map((ref, index) => ({
    referencia: normalizar(ref),
    origem: `ocorrência ${index + 1} no PDF`,
  }));
}

// ---------- Rotas da API ----------

// Faz upload e apenas ANALISA o arquivo, sem gravar nada na base ainda
app.post('/api/verificar', upload.single('arquivo'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
  }

  const caminho = req.file.path;
  const extensao = path.extname(req.file.originalname).toLowerCase();

  try {
    let referenciasExtraidas = [];

    if (extensao === '.xlsx' || extensao === '.xls') {
      referenciasExtraidas = extrairDoExcel(caminho);
    } else if (extensao === '.pdf') {
      referenciasExtraidas = await extrairDoPDF(caminho);
    } else {
      return res.status(400).json({ erro: 'Formato não suportado. Envie .xlsx, .xls ou .pdf.' });
    }

    const baseAtual = lerBaseDeDados();
    const referenciasJaUsadas = new Set(baseAtual.map((r) => r.referencia));

    // Detecta duplicatas dentro do próprio arquivo também
    const vistasNesteArquivo = new Set();

    const resultado = referenciasExtraidas.map((item) => {
      let status = 'nova';
      let motivo = '';

      if (referenciasJaUsadas.has(item.referencia)) {
        status = 'duplicada';
        motivo = 'Referência já registrada na base de dados.';
      } else if (vistasNesteArquivo.has(item.referencia)) {
        status = 'duplicada';
        motivo = 'Referência repetida dentro do próprio arquivo enviado.';
      }

      vistasNesteArquivo.add(item.referencia);

      return {
        referencia: item.referencia,
        origem: item.origem,
        status,
        motivo,
      };
    });

    fs.unlink(caminho, () => {}); // limpa o arquivo temporário

    res.json({
      totalEncontradas: resultado.length,
      totalDuplicadas: resultado.filter((r) => r.status === 'duplicada').length,
      resultado,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ erro: 'Erro ao processar o arquivo.', detalhe: err.message });
  }
});

// Confirma e grava na base apenas as referências marcadas como "novas"
app.post('/api/registrar', (req, res) => {
  const { referencias } = req.body; // array de strings

  if (!Array.isArray(referencias)) {
    return res.status(400).json({ erro: 'Envie um array de referências.' });
  }

  const baseAtual = lerBaseDeDados();
  const jaExistentes = new Set(baseAtual.map((r) => r.referencia));

  const adicionadas = [];
  const ignoradas = [];

  referencias.forEach((ref) => {
    const refNormalizada = normalizar(ref);
    if (jaExistentes.has(refNormalizada)) {
      ignoradas.push(refNormalizada);
    } else {
      baseAtual.push({ referencia: refNormalizada, registradoEm: new Date().toISOString() });
      jaExistentes.add(refNormalizada);
      adicionadas.push(refNormalizada);
    }
  });

  salvarBaseDeDados(baseAtual);

  res.json({ adicionadas, ignoradas });
});

// Lista todas as referências já registradas
app.get('/api/referencias', (req, res) => {
  res.json(lerBaseDeDados());
});

// Remove uma referência da base (útil para testes/gestão)
app.delete('/api/referencias/:ref', (req, res) => {
  const refParaRemover = normalizar(req.params.ref);
  const baseAtual = lerBaseDeDados();
  const novaBase = baseAtual.filter((r) => r.referencia !== refParaRemover);
  salvarBaseDeDados(novaBase);
  res.json({ removida: refParaRemover, restantes: novaBase.length });
});

app.listen(PORT, () => {
  console.log(`Servidor rodando em http://localhost:${PORT}`);
});
