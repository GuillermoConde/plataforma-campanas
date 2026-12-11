/** Pantallas de acceso: código de campaña, ingreso, cambio de clave y política de datos. */
import { h, limpiar, formulario, errorAviso, aviso } from '../ui.js';
import { llamar, resolverCampana } from '../api.js';
import { estado } from '../estado.js';
import { aplicarTema } from '../tema.js';
import { pantallaDiagnostico } from './diagnostico.js';

function marco(contenedor, ...hijos) {
  const marca = (estado.conf && estado.conf.marca) || (estado.campana && estado.campana.marca) || {};
  const logo = marca.logo || marca.logoUrl;
  limpiar(contenedor, h('div', { class: 'acceso' },
    logo ? h('img', { class: 'logo-grande', src: logo, alt: 'Logo de la campaña' }) : h('div', { class: 'logo-grande vacio' }, '🗳️'),
    ...hijos));
}

export function pantallaCodigo(contenedor, codigoFijo, alElegir) {
  const f = formulario([{ nombre: 'codigo', etiqueta: 'Código de campaña', requerido: true, ayuda: 'Se lo entrega el equipo de su campaña (6 caracteres).', atributos: { autocapitalize: 'characters', autocomplete: 'off', maxlength: 12 } }], { codigo: codigoFijo });
  const boton = h('button', { class: 'primario grande', onclick: async () => {
    if (!f.validar()) return;
    boton.disabled = true;
    try {
      const c = await resolverCampana(f.leer().codigo);
      c.codigo = f.leer().codigo.toUpperCase();
      aplicarTema(c.marca);
      await alElegir(c);
    } catch (e) { errorAviso(e); } finally { boton.disabled = false; }
  } }, 'Continuar');
  marco(contenedor, h('h1', null, 'Bienvenido'), h('p', null, 'Ingrese el código de su campaña.'), f.el, boton);
  if (codigoFijo) boton.click();
}

export function pantallaLogin(contenedor, alIngresar, alCambiarCampana) {
  const f = formulario([
    { nombre: 'identificador', etiqueta: 'Correo o celular', requerido: true, atributos: { autocomplete: 'username', inputmode: 'email' } },
    { nombre: 'clave', etiqueta: 'Clave', tipo: 'password', requerido: true, atributos: { autocomplete: 'current-password' } }
  ]);
  const boton = h('button', { class: 'primario grande', type: 'submit' }, 'Ingresar');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!f.validar()) return;
    boton.disabled = true;
    try {
      const r = await llamar('auth.login', f.leer(), { reintentos: 1 });
      if (r.requiereCodigo) return pantallaCodigoVerificacion(contenedor, r, alIngresar, () => pantallaLogin(contenedor, alIngresar, alCambiarCampana));
      await alIngresar(r);
    } catch (err) { errorAviso(err); } finally { boton.disabled = false; }
  } }, f.el, boton);
  const nombre = (estado.conf && estado.conf.campana && estado.conf.campana.nombre) || (estado.campana && estado.campana.nombre);
  marco(contenedor, h('h1', null, nombre || 'Ingreso'), (estado.conf && estado.conf.marca && estado.conf.marca.eslogan) ? h('p', { class: 'eslogan' }, estado.conf.marca.eslogan) : null,
    form, h('button', { class: 'enlace', onclick: alCambiarCampana }, 'Cambiar de campaña'),
    h('button', { class: 'enlace', onclick: () => pantallaDiagnostico(contenedor, () => pantallaLogin(contenedor, alIngresar, alCambiarCampana)) }, 'Probar conexión'));
}

/** Segundo paso del ingreso (Coordinador General y Gerencia): código de 6 dígitos enviado al correo. */
export function pantallaCodigoVerificacion(contenedor, desafio, alIngresar, alVolver) {
  const f = formulario([{ nombre: 'codigo', etiqueta: 'Código de verificación', requerido: true, ayuda: 'Lo enviamos a ' + desafio.destino + '. Vence en 10 minutos.',
    atributos: { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, pattern: '\\d{6}' } }]);
  const boton = h('button', { class: 'primario grande', type: 'submit' }, 'Verificar');
  const form = h('form', { onsubmit: async (e) => {
    e.preventDefault();
    if (!f.validar()) return;
    boton.disabled = true;
    try { await alIngresar(await llamar('auth.verificarCodigo', { desafio: desafio.desafio, codigo: f.leer().codigo }, { reintentos: 1 })); } catch (err) {
      errorAviso(err);
      if (err.codigo === 'CODIGO_VENCIDO') alVolver();
    } finally { boton.disabled = false; }
  } }, f.el, boton);
  marco(contenedor, h('h1', null, 'Verificación en dos pasos'), h('p', null, 'Por seguridad, su rol requiere un código adicional.'), form,
    h('button', { class: 'enlace', onclick: alVolver }, 'Volver'));
  setTimeout(() => f.entradas.codigo.focus(), 50);
}

export function pantallaCambioClave(contenedor, obligatoria, alCambiar) {
  const campos = [
    { nombre: 'claveNueva', etiqueta: 'Nueva clave', tipo: 'password', requerido: true, ayuda: 'Mínimo 8 caracteres, con letras y números.', atributos: { autocomplete: 'new-password', minlength: 8 } },
    { nombre: 'confirmar', etiqueta: 'Repita la nueva clave', tipo: 'password', requerido: true, atributos: { autocomplete: 'new-password' } }
  ];
  if (!obligatoria) campos.unshift({ nombre: 'claveActual', etiqueta: 'Clave actual', tipo: 'password', requerido: true, atributos: { autocomplete: 'current-password' } });
  const f = formulario(campos);
  const boton = h('button', { class: 'primario grande', onclick: async () => {
    if (!f.validar()) return;
    const d = f.leer();
    if (d.claveNueva !== d.confirmar) return aviso('Las claves no coinciden', 'error');
    boton.disabled = true;
    try { const r = await llamar('auth.cambiarClave', d); aviso('Clave actualizada', 'ok'); await alCambiar(r.token); } catch (e) { errorAviso(e); } finally { boton.disabled = false; }
  } }, 'Guardar clave');
  if (!obligatoria) {
    contenedor.append(f.el, boton);
  } else {
    marco(contenedor, h('h1', null, 'Cree su clave personal'), h('p', null, 'Por seguridad, reemplace la clave temporal.'), f.el, boton);
  }
}

/**
 * Política de tratamiento para los INTEGRANTES del equipo (sus propios datos y,
 * opcionalmente, compartir su ubicación para coordinación por ubicación).
 */
export function pantallaPolitica(contenedor, alAceptar) {
  const pol = estado.conf.politica;
  const acepta = h('input', { type: 'checkbox', id: 'pol_acepta' });
  const ubic = h('input', { type: 'checkbox', id: 'pol_ubic' });
  const boton = h('button', { class: 'primario grande', onclick: async () => {
    if (!acepta.checked) return aviso('Debe aceptar la política para usar la aplicación', 'error');
    boton.disabled = true;
    try { await llamar('sesion.aceptarPolitica', { version: pol.version, compartirUbicacion: ubic.checked }); await alAceptar(); } catch (e) { errorAviso(e); } finally { boton.disabled = false; }
  } }, 'Continuar');
  marco(contenedor, h('h1', null, 'Tratamiento de datos personales'),
    h('div', { class: 'politica' }, pol.texto),
    h('label', { class: 'check' }, acepta, h('span', null, 'He leído y acepto la política de tratamiento de datos (versión ' + pol.version + ').')),
    h('label', { class: 'check' }, ubic, h('span', null, 'Autorizo compartir mi ubicación aproximada mientras uso la app, para coordinación del equipo (opcional, puede retirarla en "Mi perfil").')),
    boton);
}
