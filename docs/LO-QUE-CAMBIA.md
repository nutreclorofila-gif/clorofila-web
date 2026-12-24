# Lo que cambia con la próxima publicación

Rama `claude/web-acumulado`, al 24/12/2026. Sin publicar.
Incluye `claude/google-23-12` hasta fc406e3. La tanda anterior salió el 23/12 a las 00:11 (PR 53).

## Lo que se va a ver distinto

1. **Gracias (lo más urgente):** antes de decir «El pago no se hizo», la página pregunta si el pago entró. Evita que alguien pague dos veces.
2. **Pastas:** el título dice «Taller de pastas sin gluten» en vez de «Pastas sin gluten».
3. **Pie de todas las páginas:** el enlace al curso dice «Curso de cocina» en vez de «El curso».
4. **Reseñas:** 54 en Google, en vez de 50.
5. **Guía del bicarbonato:** aclara que el estudio se hizo solo con manzanas.
6. **Guía del tofu:** contesta a qué sabe y para qué sirve.
7. **Guía del aceite de oliva:** dice arriba a qué temperatura humea.
8. **Fotos:** 14 páginas suman un tamaño intermedio, más liviano en el celular.
9. **Grupos y Empresas:** las frases de diciembre pasan a «Celebraciones», que sirve todo el año.
10. **Grupos y Empresas, bebida:** dice «Si quieren, sumamos vino o kombucha». Antes Grupos decía «incluida o aparte».
11. **Grupos y Empresas, horario:** la noche es segura y el mediodía va «a confirmar». El título de Grupos pasa a «Una noche de cocina, solo para tu grupo». Las guías de cumpleaños, despedidas y empresas, y Experiencias, dicen lo mismo sobre el horario y la bebida.
12. **Empresas, Leonardo:** «con 25 años de oficio» en vez de «chef con 25 años de oficio». Falta que Leo lo vea.
13. **Portada, curso:** el bloque del curso suma el precio y un botón. El arranque no cambia.
14. **Portada, «Entender la cocina…»:** sube y queda después del curso y los talleres.
15. **Curso:** el ahorro de $2.200 por pagar el curso completo se dice arriba y en positivo.
16. **Contacto:** la foto muestra la cocina del estudio con un grupo. Antes eran unas flores a contraluz.
17. **Talleres:** el recuadro del curso nombra los tres grupos. Antes solo el de los miércoles.
18. **Portada, tapeo y grupos:** se saca una frase repetida sobre febrero, y dice «La fecha la eligen ustedes».
19. **Pastas y Leonardo:** el título de Pastas entra en dos renglones y la foto de Leonardo ya no se corta en el celular.
20. **Pie de todas las páginas:** se saca el año, para que no quede viejo en enero.
21. **Programa:** la foto muestra las caras y las manos, y el precio destacado es $12.200, igual que en Curso.
22. **Grupos, Artículos, Eventos y página de error:** separaciones entre párrafos y una letra que no era la del sitio.

## Lo que cambia solo para Google

23. **Curso:** los datos dicen «Curso de cocina saludable sin gluten», igual que la página.
24. **Gift card:** la descripción es más corta, para que no salga cortada, y la marca va con el tipo que pide Google.
25. **Guía del bicarbonato:** el título es «Lavar frutas y verduras con bicarbonato: ¿sirve?».

## Qué espera

| Qué | Quién lo hace | Cuándo |
|---|---|---|
| Enlaces mal copiados, como `/grupos.` (`netlify.toml`) | web | Solo si Leo da permiso |
| Conteo de la inscripción al curso (`claude/inscripcion-curso-apartada`) | optimizando Google | No va: Leo no lo aprobó |

## Reglas

- Se publica solo cuando Leo escribe «publicá», «publica», «publicalo» o «publicala» en el chat de web.
- Son 25 cambios. El de Gracias conviene publicarlo pronto: mientras tanto, alguien puede pagar dos veces.
- No hay vista previa de Netlify: está apagada a propósito porque gasta créditos.
