import { h } from './dom';
import type { Picture } from './pictures';

/** One of the paper pictures. It is decoration, so it has no alt text: the words beside it, or the name of the button around it, say everything. */
export const picture = (p: Picture, className = '') => h('img', { src: p.src, alt: '', width: p.w / 2, height: p.h / 2, className, draggable: false });

/** Half of it: the lower half in colour, the rest only an outline. */
export const halfPicture = (p: Picture) => h('span', { className: 'half' }, picture(p, 'outline'), picture(p, 'lower'));
