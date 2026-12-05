# Registro de Modelos y Propuestas Visuales — `ascii-gift`

Documento vivo para diseñar, comparar y aprobar modelos 3D/ASCII antes de escribir código.

> **Regla de trabajo:** Ningún modelo nuevo o rediseño mayor se implementa en `src/` sin quedar registrado y aprobado primero aquí.

## Restricciones técnicas y estéticas del proyecto (siempre vigentes)
- **Pantalla objetivo:** móvil vertical (Galaxy S24, ~`380×840px`, JetBrains Mono `7.5px` → celda ~`4.5×9px`, relación `1:2`).
- **Juego de caracteres:** estrictamente ASCII 7-bit disponible en [`src/engine/palette.ts`](../src/engine/palette.ts) (`GLYPH_CHARS`).
- **Motor:** renderizado propio sobre `GridBuffer` + Z-buffer compartido + WebGL2 instanciado (sin Three.js).
- **Post-procesado:** CRT plano fluorescente (`crtMode: 'fluorescent'`, `curvature: 0`) con bloom luminoso que preserva el tono; evitar RGB excesivamente saturados al blanco para no quemar detalles.
- **Iluminación reactiva:** 3 fuentes en Escena 2 (luna por giroscopio, rebote vivo de aurora, brillo del toque).

---

## Índice de Modelos

| ID | Elemento | Escena | Estado | Notas |
|---|---|---|---|---|
| `M-01` | Rosa 3D paramétrica (28 pétalos, tallo, espinas, 3 ramas) | Escena 2 | `Implementado` | Referencia visual principal (`auroraRose.ts`). |
| `M-02` | Abeja visitante HD (`MAX_BEES = 1`, capa `4.2px`) | Escena 2 → Fase 1 | `Implementado` | Abeja 3D anatómica completa (6 patas, antenas en L, 4 alas venadas) en capa micro-ASCII `4.2px`, estela dorada corta, zumbido seco y despedida al 3.er toque. |
| `M-03` | Mariposa 3D Morpho Zafiro & Oro (capa `4.2px`) | Escena 2 → Fase 2 | `Implementado` | Propuesta `A` con colas sutiles *Swallowtail* en capa micro-ASCII `4.2px`, activada al 3.er toque a la abeja (+ respaldo `~28s`), con viraje de aurora a violeta-estelar. |

---

# `M-02` — Abejas 3D ASCII (Escena 2)

> **Cómo se generaron estas imágenes:** cada vista previa fue renderizada con el **motor WebGL2 real del proyecto** (`WebGL2AsciiRenderer`), la fuente real `JetBrains Mono`, el shader **`crtMode: 'fluorescent'`** (`curvature: 0`) y la rosa 3D real (`AuroraRoseEngine`) en proporción móvil (`7.5px`), sin mockups inventados ni filtros externos.

### Comparativa general (A–F lado a lado)

![Comparativa general de las 6 propuestas de abejas en WebGL2 CRT fluorescente](./previews/bee-comparison.png)

### Referencia de lo que ya probamos (baseline para comparar)
- **v1 (`00477d9`):** sprite 2D fijo `7×4` celdas. Descartado por verse cuadrado (relación `7:8` en pantalla), plano (sin perspectiva ni rotación 3D) y con alas binarias de 2 frames.
- **v2 (actual en local, sin commit):** ray-casting 3D analítico (elipsoides + alas translúcidas con *alpha-blend* y plegado al posarse + 3 luces). Mejoró mucho la tridimensionalidad y el movimiento, pero al usar solo `REALISTIC_RAMP` puede sentirse todavía algo "borroso" o abstracto a escala móvil pequeña.

---

## Alternativas propuestas para explorar

### Propuesta A — Abeja Botánica 3D de Malla Poligonal (mismo lenguaje que la Rosa)

![Propuesta A — Abeja Botánica 3D de Malla Poligonal](./previews/bee-A.png)

- **Concepto:** Construir la abeja con una malla paramétrica real (`createBeeMesh()`) de triángulos — exactamente igual que `createRoseMesh()` — con anillos abdominales ligeramente abultados, cintura fina (peciolo), tórax esculpido, cabeza con ojos saltones, 2 pares de alas como mallas curvadas y patas traseras que cuelgan en vuelo.
- **Cómo se vería en móvil (perfil en vuelo vs. posada):**
```text
En vuelo (~12x6 celdas):             Posada con alas plegadas (~11x4):
       /\ .                                ~::/'
      /::\\                               ~:::'=++o,
     `:::\===+%o'                         =+#*%#*+o'
    ~=%#%*%#*++'                          ;=+#*%=-
     ':*#%-;'                              '  '
         '
```
- **Paleta (CRT fluorescente):**
  - Franjas miel: `rgb(245, 186, 28)` → sombra `rgb(172, 104, 14)`
  - Quitina oscura con brillo especular: `rgb(56, 34, 20)` + reflejo luna `rgb(185, 150, 110)`
  - Alas iridiscentes: `rgb(142, 232, 248)` / `rgb(198, 178, 250)`
- **Pros:** Coherencia total con la rosa; relieve real entre segmentos del abdomen; iluminación idéntica.
- **Contras:** A escala pequeña (~10 cols), triángulos diminutos pueden parpadear (*aliasing* sub-celda) si no se aumenta el tamaño o se usa supermuestreo.

---

### Propuesta B — Abeja Caligráfica / Ilustración Científica (máxima legibilidad instantánea)

![Propuesta B — Abeja Caligráfica / Ilustración Científica](./previews/bee-B.png)

- **Concepto:** Priorizar que el ojo reconozca *"es una abeja"* en 0.2 segundos. Usa orientación 3D real (`yaw`, `pitch`, `roll`, escala por perspectiva `Z` y 3 luces para colorear), pero dibuja el contorno y anatomía con **glifos caligráficos curados por vista** (perfil, 3/4, dorsal, frontal) — tipo grabado botánico luminoso en ASCII.
- **Cómo se vería en móvil:**
```text
Perfil en vuelo (~11x5):             3/4 acercándose (~9x5):          Posada (~10x4):
      ./\.                                .//.                            .--.
     /::::\                              /:::\                          .~::::~.
   -(=#=#=8o'                           (=#=8o'                        -(=#=#=8o
     `---''                              `--'                           `  ' '
```
- **Paleta (CRT fluorescente):**
  - Cuerpo dorado cálido `rgb(250, 198, 36)`, rayas `#` en café ámbar `rgb(92, 48, 18)` (más visibles contra el fondo oscuro), cabeza `o` en negro brillante con brillo `'` de antena, alas en cian-perla translúcido.
- **Pros:** Silueta **100% inconfundible** incluso muy pequeña; cero ruido visual; súper rápida en móvil.
- **Contras:** Transiciones entre ángulos de cámara (perfil ↔ frontal) se ven menos fluidas que un volumen 3D continuo; estética un poco más "ilustrada/estilizada" que fotorrealista.

---

### Propuesta C — Abeja Melífera "Macro Realista" (mayor detalle anatómico)

![Propuesta C — Abeja Melífera Macro Realista](./previews/bee-C.png)

- **Concepto:** Aumentar ligeramente el tamaño en mundo (~`1.35×`, unas `15–17` cols × `6–7` filas en móvil) y hacer el vuelo más pausado y majestuoso para que cada parte anatómica tenga espacio real de celdas: **ojos compuestos, antenas curvadas en 2 segmentos, cintura estrecha marcada, 3 franjas anchas nítidas, 2 pares de alas con venación (`/`, `\`, `:`), y 6 patitas delicadas colgando con polen dorado**.
- **Cómo se vería en móvil (perfil en vuelo):**
```text
           ./::\.
          /::''::\
         /:' .:::\.
     .-=*%##%%##%**8o'
    ~:=*%###%%###%*8O"`
      `-=*%##%%##*-'
         '  ,:  '
```
- **Paleta (CRT fluorescente):**
  - Degradado dorsal→ventral muy rico: lomo dorado brillante `rgb(252, 206, 46)`, vientre ámbar profundo `rgb(185, 112, 20)`, ojos `O` en obsidiana con destello blanco-aurora, polen `:` en amarillo neón suave `rgb(255, 224, 68)`.
- **Pros:** El nivel de realismo y detalle más alto posible en ASCII 7-bit; impresiona muchísimo al verla de cerca en el teléfono.
- **Contras:** Al ser más grande, 3 abejas juntas pueden ocupar bastante espacio visual sobre la rosa (quizá convendría limitar a 2 abejas o separar más sus órbitas).

---

### Propuesta D — Abeja "Hada de Néctar" (Fantasía Etérea / Estilo Ghibli)

![Propuesta D — Abeja Hada de Néctar estilo Ghibli](./previews/bee-D.png)

- **Concepto:** Afinar las abejas al tono mágico del audio (arpa/celesta en escala Lidia) y la aurora boreal. Abeja más grácil y pequeña (~`9×4` celdas), abdomen ligeramente bioluminiscente en oro-miel cálido, **alas en forma de abanico luminoso de cristal líquido** con *motion blur* amplio y una **estela delicada de polvo de polen** (`*`, `'`, `.`) que dibuja curvas suaves alrededor de los pétalos.
- **Cómo se vería en móvil:**
```text
En vuelo con estela (~12x5):
           . ' .
          '::/::'
   .  '  ~==%#%o'
  .      `::*'
```
- **Paleta (CRT fluorescente):**
  - Núcleo dorado suave `rgb(252, 210, 62)` con halo cálido; alas mezclando tonos vivos de la aurora (esmeralda → cian → lavanda según `auroraPhase`).
- **Pros:** Armonía poética increíble con la rosa, la aurora y la música; nunca se ve tosca ni recargada; la rosa sigue siendo 100% la protagonista.
- **Contras:** Menos "abeja realista de documental" y más "criatura mágica / espíritu polinizador".

---

### Propuesta E — Abejorro Esponjoso (*Bumblebee* Botánico)

![Propuesta E — Abejorro Esponjoso Botánico](./previews/bee-E.png)

- **Concepto:** En vez de abeja melífera estilizada, un **abejorro nocturno esponjoso y tierno**: cuerpo más redondeado, borde con glifos suaves (`~`, `:`, `'`, `*`) para textura de pelaje dorado, **2 franjas gruesas muy contrastadas** (miel intensa + terciopelo oscuro), alas más cortas con batido rapidísimo en aura circular y un vuelo más juguetón con leve bamboleo.
- **Cómo se vería en móvil:**
```text
En vuelo (~10x5):                    Posado (~9x4):
      .::.                                 ~::'
     ':\/:'                              ~=*#%#o'
   ~=*%##%*=o'                          ~=*%##%*o
    ~=*##%*='                            `=*#%='
      `::'                                '  '
```
- **Paleta (CRT fluorescente):**
  - Pelaje dorado intenso `rgb(252, 198, 28)` + punta del abdomen crema-dorado `rgb(242, 212, 128)` + franja central chocolate-ébano `rgb(52, 30, 18)` con brillo suave.
- **Pros:** Súper expresivo, tierno y fotogénico para un regalo; las 2 bandas gruesas se distinguen clarísimo en pantalla pequeña.
- **Contras:** Es más rechoncho que una abeja clásica (si buscas elegancia estilizada, puede sentirse demasiado "cute").

---

### Propuesta F — Híbrido: Motor 3D Real (v2) + Glifos Semánticos Anatómicos + Patitas y Cintura Marcada

![Propuesta F — Híbrido 3D con Glifos Semánticos Anatómicos](./previews/bee-F.png)

- **Concepto:** Conservar todo lo bueno del ray-casting 3D real (perspectiva exacta, rotación fluida `yaw/pitch/roll`, Z-buffer, 3 luces reactivas al giroscopio, alas translúcidas con *alpha-blend* que se pliegan al posarse), pero resolver por qué una malla/raycast genérico se ve "poco abeja" en ASCII:
  1. **Marcar la anatomía real:** estrechar claramente la **cintura (peciolo)** entre tórax y abdomen, afinar el **aguijón/cola**, y añadir **patitas traseras colgantes** (2–3 celdas delicadas con polen dorado) cuando vuela.
  2. **Glifos semánticos por parte del cuerpo** (en lugar de una única rampa genérica):
     - Cabeza y ojos compuestos: `o` / `O` / `0` con reflejo brillante
     - Tórax peludo dorado: `*` / `%` / `@` / `~` (textura esponjosa)
     - Franjas doradas del abdomen: `=` / `+` / `%` (bandas limpias)
     - Franjas de quitina oscura: `#` / `-` / `:` con brillo especular satinado
     - Alas translúcidas: borde frontal `/` o `\` y membrana `.` `'` `:` con *alpha-blend* sobre pétalos
  3. **Mejor contraste de rayas** y ángulo de alas más elegante en vuelo (abanico en V luminoso con venación sutil).
- **Cómo se vería en móvil (perfil en vuelo vs. posada):**
```text
En vuelo (~12x6):                    Posada sobre pétalo (~11x4):
        ./:\                               ~:::/'
       /:::\\                             ~:::'*%o'
      '::::\*%o'                          ~=%#%*%o'
     -=%#%*%*O`                           `=%#%=-
      `=#%=-:'                              '  '
         '
```
- **Paleta (CRT fluorescente):**
  - Igual que v2 pero con mayor separación entre oro miel (`rgb(250, 194, 24)`), tórax ámbar-peludo (`rgb(246, 174, 30)`), quitina oscura brillante (`rgb(58, 34, 20)` + especular `rgb(180, 145, 110)`) y alas vidrio-aurora translúcidas.
- **Pros:** Mantiene 100% la física y tridimensionalidad real (gira en cualquier ángulo sin saltos, reacciona al giroscopio y al toque, pliega las alas) **y** gana la claridad instantánea de un diseño ASCII artesanal.
- **Contras:** Requiere calibrar bien las reglas de glifos para que no pierdan suavidad al rotar de frente.

---

## Tabla comparativa rápida

| Propuesta | Realismo 3D | Legibilidad en móvil (`7.5px`) | Vibe / Sensación | Protagonismo vs. Rosa |
|---|---|---|---|---|
| **A. Malla Poligonal 3D** | Alto | Media | Escultórico / botánico | Equilibrado |
| **B. Caligráfica Científica** | Medio | Muy alta | Ilustración retro fina | Sutil / elegante |
| **C. Macro Realista** | Muy alto | Muy alta | Entomología detallada | Alto (más grandes) |
| **D. Hada de Néctar** | Medio-Alto | Alta | Mágico / Ghibli | Muy respetuoso |
| **E. Abejorro Esponjoso** | Alto | Muy alta | Tierno / cálido | Equilibrado |
| **F. Híbrido 3D + Glifos Semánticos** | Muy alto | Muy alta | Realista + artesanal | Equilibrado |

---

## Decisión aprobada e implementada (`M-02`)
- [x] **Diseño elegido:** Híbrido 3D con glifos semánticos (`Propuesta F`) en escala más pequeña y delicada (`scale: 0.78`), con cintura marcada, ojos compuestos, patitas con polen y alas translúcidas con plegado real al posarse.
- [x] **Cantidad:** reducida a **1 sola abeja** (`MAX_BEES = 1`) recorriendo 5 puntos distintos de los pétalos de la rosa.
- [x] **Estela dorada corta de polen:** rastro corto y delicado en oro miel / ámbar cálido / destello iridiscente (`*` → `'` → `.`) emitido detrás del abdomen durante el vuelo y disipándose al posarse.
- [x] **Audio al tocarla (zumbido seco no musical):** doble oscilador de aleteo (~182–196 Hz con micro-turbulencia, sin melodía ni reverb), doble filtro formante de insecto (~840 Hz y ~1980 Hz) + ruido de aire modulado por el aleteo, bloqueando durante `0.65s` las campanitas de rotación (`playRoseShimmer`) para que nunca se encime sonido musical.

![Resultado final implementado de M-02 en WebGL2 CRT fluorescente](./previews/bee-final.png)

---

### Exploración Alta Definición (`M-02 HD`): ¿cómo dar mucha más complejidad a la abeja?

> **Hallazgo técnico importante:** [`src/engine/glyphAtlas.ts`](../src/engine/glyphAtlas.ts#L25) tenía un piso mínimo oculto (`Math.max(8, ...)`), por lo que el `7.5px` de la Escena 2 se estaba renderizando en realidad a `8px`. Quitando ese piso en WebGL2 (con atlas `dpr = 2`), podemos renderizar la abeja 3D anatómica completa (**abdomen de 5 segmentos, cintura fina, ojos compuestos, antenas acodadas en L, 6 patas articuladas con polen y 4 alas translúcidas con venación**) en dos modos:

#### Comparativa directa (Actual `8px` vs. Opción 1 Micro-ASCII `4.2px` vs. Opción 2 Global `5.6px`)

![Comparativa HD: Actual 7.5px vs Opción 1 Micro-ASCII 4.2px vs Opción 2 5.6px uniforme](./previews/bee-hd-comparison.png)

#### Opción 1 — Capa Micro-ASCII 3D dedicada (`4.2px`) sobre Rosa (`7.5px`–`8px`)
![Opción 1 — Capa Micro-ASCII 3D 4.2px sobre Rosa](./previews/bee-hd-option1.png)
- **Cómo funciona:** segunda pasada instanciada en el mismo FBO de `WebGL2AsciiRenderer` antes del shader CRT fluorescente.
- **Resultado:** la rosa conserva su textura ASCII clásica, mientras la abeja (y luego la mariposa) pasa de ~`28` a ~`120` celdas en el mismo tamaño físico: se distinguen las 6 patas, antenas acodadas, franjas segmentadas y venas de las alas incluso a escala real de móvil.

#### Opción 2 — Grilla uniforme más fina (`5.6px` global para toda la Escena 2)
![Opción 2 — Grilla uniforme 5.6px global](./previews/bee-hd-option2.png)
- **Cómo funciona:** una sola grilla uniforme más densa (~`75%` más celdas en toda la pantalla).
- **Resultado:** coherencia 100% uniforme en toda la escena; **tanto la rosa como la aurora y la abeja** ganan un salto notable de nitidez y detalle (pétalos, espinas y hojas más sedosos, y abeja de ~`65` celdas con patas, antenas y ojos visibles).

> **Bonus combinable:** también se pueden combinar (`5.6px` para la rosa + `4.2px` para la abeja/mariposa) si quieres el máximo nivel de detalle en todo.


---

# `M-03` — Mariposa 3D ASCII (Siguiente fase sobre la Rosa)

### Disparador aprobado (Opción 1 — sin textos ni tutoriales)
- **Activación interactiva:** los 2 primeros toques/roces sobre la abeja (`M-02`) reproducen su zumbido orgánico y la hacen volver a la rosa; al **3.er toque**, la abeja realiza una espiral ascendente luminosa dejando polen dorado y **se despide hacia la aurora**.
- **Respaldo suave por tiempo:** si el usuario solo admira o gira la rosa sin tocar 3 veces a la abeja, tras ~`28s` la abeja igual se despide suavemente para que nadie se pierda la llegada de la mariposa.
- **Llegada e interacción de la mariposa:** ~`1.4s` después de la despedida, la mariposa entra planeando con aleteo lento y majestuoso, **se posa sobre la corona de la rosa** respirando suavemente con sus alas (abre y cierra en V despacio) y al tocarla se eleva con un destello de escamas luminosas, planea en arco alrededor de la rosa y vuelve a posarse (con sonido mágico suave de aleteo/arpa y háptica delicada).

> **Cómo se generaron estas imágenes:** renderizadas con el **motor WebGL2 real del proyecto** (`WebGL2AsciiRenderer`), `JetBrains Mono`, **`crtMode: 'fluorescent'`** y la rosa 3D real (`AuroraRoseEngine`) en formato móvil (`7.5px`).

### Comparativa general (A–E lado a lado)

![Comparativa general de las 5 propuestas de mariposa 3D en WebGL2 CRT fluorescente](./previews/butterfly-comparison.png)

---

## Alternativas visuales propuestas (alto impacto + colores complementarios)

### Propuesta A — Morpho Zafiro & Oro Celestial
![Propuesta A — Morpho Zafiro y Oro Celestial](./previews/butterfly-A.png)
- **Paleta complementaria:** azul zafiro / cian eléctrico iridiscente (`#14c8ff` → `#2864ff`), borde aterciopelado obsidiana-índigo con **perlas doradas**, y polvo de oro en la raíz de las alas.
- **Impacto sobre la rosa carmesí:** contraste complementario-triádico máximo; sobre los pétalos rojo vino parece una **joya azul eléctrica luminosa**.
- **Vibe:** icónica, hipnótica y muy contrastada.

---

### Propuesta B — Mariposa Luna de Aurora (*Actias luna* Fantasía)
![Propuesta B — Mariposa Luna de Aurora](./previews/butterfly-B.png)
- **Paleta complementaria:** degradado **turquesa menta luminoso → violeta orquídea** con **4 ocelos (ojos de pavo real) dorados y magenta**, más **colas largas curvadas** en las alas inferiores.
- **Impacto sobre la rosa carmesí:** armoniza mágicamente con la aurora boreal como si hubiera nacido de ella; las colas largas le dan una silueta de cuento de hadas súper distintiva.
- **Vibe:** etérea, onírica y de fantasía nocturna.

---

### Propuesta C — Monarca Solar & Ámbar Estelar
![Propuesta C — Monarca Solar y Ambar Estelar](./previews/butterfly-C.png)
- **Paleta complementaria:** **naranja mandarina brillante → oro miel** con venación oscura estilo vitral y lunares **blanco-perla** en los bordes.
- **Impacto sobre la rosa carmesí:** contraste térmico muy cálido frente al cielo nocturno y la aurora fría esmeralda/cian; se reconoce al instante como mariposa clásica luminosa.
- **Vibe:** cálida, solar, entrañable e inolvidable.

---

### Propuesta D — Cristal de Ópalo / Prisma Nocturno
![Propuesta D — Cristal de Opalo Prisma Nocturno](./previews/butterfly-D.png)
- **Paleta complementaria:** alas prismáticas **cian → índigo → amatista → puntas rosa-dorado** con filigrana brillante en el borde que cambia de matiz al mover el giroscopio del teléfono.
- **Impacto sobre la rosa carmesí:** bajo el CRT fluorescente parece hecha de **cristal de aurora vivo**; cada inclinación de muñeca hace bailar sus reflejos.
- **Vibe:** futurista-mágica, delicada y luminosa.

---

### Propuesta E — Emperatriz Dorada & Amatista
![Propuesta E — Emperatriz Dorada y Amatista](./previews/butterfly-E.png)
- **Paleta complementaria:** corazón **oro antiguo brillante** que florece hacia **amatista real y magenta eléctrico**, rematado con **colas estilizadas y gotas turquesa** en las alas traseras.
- **Impacto sobre la rosa carmesí:** combinación sumamente romántica y lujosa (oro + amatista + destello turquesa sobre rosa carmesí).
- **Vibe:** elegante, romántica y de altísimo impacto visual.

---

## Tabla comparativa rápida (`M-03`)

| Propuesta | Contraste sobre la rosa roja | Armonía con la aurora | Silueta | Sensación principal |
|---|---|---|---|---|
| **A. Morpho Zafiro & Oro** | Máximo (azul eléctrico vs. carmesí) | Muy alta | Clásica amplia | Joya hipnótica |
| **B. Luna de Aurora** | Muy alto (turquesa + ocelos) | Total | Con colas largas | Cuento mágico / fantástico |
| **C. Monarca Solar** | Alto (oro/naranja vs. aurora fría) | Contraste cálido | Clásica vitral | Cálida y entrañable |
| **D. Cristal de Ópalo** | Alto (filigrana dorada + prisma) | Total | Ligera prismática | Pura luz reactiva al giroscopio |
| **E. Emperatriz Dorada & Amatista** | Muy alto (oro + turquesa + violeta) | Muy alta | Con colas elegantes | Romántica y majestuosa |

## Decisión aprobada e implementada (`M-02 HD` + `M-03`)
- [x] **Arquitectura HD elegida:** **Opción 1 — Capa micro-ASCII `4.2px`** (en móvil; `5.4px` escritorio) renderizada en una segunda pasada instanciada en el mismo FBO de [`WebGL2AsciiRenderer`](../src/engine/webgl2Renderer.ts) antes del shader `crtMode: 'fluorescent'`.
- [x] **Abeja 3D HD (`M-02`):** abdomen arqueado de 5 segmentos, 6 patas articuladas con polen, antenas acodadas en L, ojos compuestos y 4 alas translúcidas con venación; se despide en espiral ascendente al **3.er toque** (o tras ~`28s` de respaldo).
- [x] **Mariposa 3D Morpho Zafiro & Oro (`M-03`):** **Propuesta A** con colas sutiles *Swallowtail* en [`src/engine/butterfly.ts`](../src/engine/butterfly.ts), respiración lenta de alas sobre la rosa, reacción al tocarla con destellos zafiro/oro, audio mágico de llegada/aleteo y viraje suave de la aurora hacia tonos violeta-estelar.

![Resultado real en producción: Fase 1 Abeja HD 4.2px y Fase 2 Mariposa Morpho Zafiro 4.2px](./previews/butterfly-final.png)
