# FUERZA

App de entrenamiento de fuerza para entrenador y clientes. PWA (se instala en el móvil desde el navegador) con **Supabase** (usuarios, base de datos, vídeos) y desplegada en **Vercel**.

## Qué hace (fase 1)

**Panel del entrenador** (`/panel`, pensado para ordenador)
- Enlace y código de invitación para tus clientes.
- Lista de clientes con estado (al día / atención / en riesgo), programa, semana, asistencia, última sesión, PAR-Q y feedback sin leer.
- Ficha del cliente: registro inicial completo, PAR-Q con las preguntas marcadas «Sí», ciclo menstrual si lo registra.
- Asignar o cambiar programa, fecha de inicio, intensidad por **RPE** o **%1RM** y un mensaje para el cliente.
- 1RM del cliente para los ejercicios del programa que van por porcentaje (la app calcula los kg redondeados a 2,5).
- Ver cada sesión registrada (kg × reps @RPE por serie), el RPE de la sesión, cómo se sintió y su comentario, y responderle.
- Biblioteca: los 6 programas semana a semana y los 84 ejercicios, con un campo para pegar el enlace de YouTube de cada uno.

**App del cliente** (`/app`, pensada para móvil)
- Registro inicial: nombre y apellidos, nacimiento, sexo, altura, peso, PAR-Q (7 preguntas), experiencia, días disponibles, objetivos (multiselección) y, para mujeres, ciclo menstrual opcional.
- **Hoy**: la siguiente sesión pendiente, sesiones hechas, asistencia, semana y el último mensaje del entrenador.
- **Programa**: las 4 semanas con los días en colores de cumplimiento.
- **Sesión**: bloques (movilidad, calentamiento, fuerza, accesorios), series × reps, RPE / %1RM con kg objetivo, vídeo de YouTube integrado, técnica, nota del entrenador, «la última vez», cambio a la alternativa y registro de kg, reps y RPE por serie.
- Al terminar: RPE de la sesión, cómo se ha sentido y comentario para el entrenador.
- **Historial**: mejores cargas y sesiones completadas con la respuesta del entrenador.

**Preparado para la fase 2** (tablas y permisos ya creados, sin pantallas): chat (`messages`), vídeos de clientes (bucket privado `client-videos`), métricas corporales (`body_metrics`) y ciclo menstrual (`cycle_settings`, `cycle_daily`).

## Cuentas y permisos

- **El primer usuario que se registra es el entrenador.** Regístrate tú antes de compartir la app.
- Los clientes se registran con tu enlace (`/registro?codigo=XXXXXX`). Con un solo entrenador, también quedan asignados a ti si no ponen código.
- Seguridad por filas (RLS): cada cliente solo ve sus datos; el entrenador ve los de sus clientes; solo el entrenador modifica programas y ejercicios.

## Puesta en marcha

### 1. Supabase
1. Crea un proyecto en [supabase.com](https://supabase.com).
2. Aplica las migraciones de `supabase/migrations/` (SQL Editor o `npx supabase db push`) y carga los datos con `supabase/seed.sql`, o bien con `select public.load_fuerza_seed('<contenido de supabase/seed-compacto.json>'::jsonb);`.
3. En **Authentication → URL Configuration**, pon como *Site URL* la dirección de Vercel (paso 2).
4. Copia de **Project Settings → API** la *Project URL* y la clave *anon / publishable*.

### 2. Vercel
1. Importa este repositorio en [vercel.com/new](https://vercel.com/new) (detecta Vite solo).
2. Añade las variables de entorno `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
3. Despliega.

### Desarrollo local
```bash
npm install
npx supabase start          # Supabase local con Docker (aplica esquema y datos)
cp .env.example .env.local  # pon la URL y la anon key que muestra el comando anterior
npm run dev
```

## Actualizar programas y ejercicios

La base de datos de programas está en `data/fuerza-programas.json` (generada desde la hoja de Excel). Tras cambiarla:
```bash
npm run seed   # regenera supabase/seed.sql y supabase/seed-compacto.json
```
y vuelve a cargarlo (seed.sql en local; `load_fuerza_seed` con el JSON compacto en la nube). Es idempotente: actualiza sin borrar el historial de los clientes y no pisa los vídeos ya pegados desde la app.
