import type { Catalogo } from './contrato.ts';
import { aBloques } from './formato.ts';
import { esInforme } from './informe.ts';
import { aplicarMemoria, leerMemoria, pedidoMemoria, propuestasMemoria } from './memoria.ts';
import { armarPrompt, PROMPT_VERSION } from './prompt.ts';
import { crearSesion } from './sesion.ts';
import { describirDatos, ejecutarTool, pasoDe, toolsParaRol } from './tools.ts';

export const catalogo: Catalogo = {
  promptVersion: PROMPT_VERSION,
  describirDatos,
  toolsParaRol,
  esCierre: esInforme,
  paso: pasoDe,
  crearSesion,
  ejecutarTool,
  armarPrompt,
  aBloques,
  leerMemoria,
  pedidoMemoria,
  propuestasMemoria,
  aplicarMemoria,
};
