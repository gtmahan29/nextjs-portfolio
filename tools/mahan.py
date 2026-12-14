"""Blender 5.2 --background --factory-startup --python tools/mahan.py -- <output-dir>
Place the front reference (1086 x 1448) in <output-dir>/reference.png.
Pack with gltfpack 1.3 -i mahan.glb -o public/models/mahan/portrait.glb -cc -ce ext -kn -km -ke -vtf -vpf -si 0.85
All coordinates below are Y-up, +Z towards the viewer. Head space is centred at the eyes.
"""
import bpy
import sys
import json
import random
from pathlib import Path
from math import asin, sin, cos, pi, tau, sqrt, exp, copysign
from mathutils import Vector as V

assert bpy.app.background, "Run this in a fresh background process"
bpy.ops.wm.read_factory_settings(use_empty=True)
out = Path(sys.argv[-1])
rng = random.Random(12)
rnd = rng.uniform


def power(x, p):
    return copysign(abs(x)**p, x)


def shade(rgb, f):
    return tuple(min(1, max(0, v*f/255)) for v in rgb) + (1,)


def interpolate(keys, steps):
    """Catmull-Rom, including radius and profile channels."""
    for i in range(len(keys)-1):
        a,b,c,d = keys[max(0,i-1)], keys[i], keys[i+1], keys[min(len(keys)-1,i+2)]
        for j in range(steps):
            t = j/steps
            yield tuple(y+.5*t*(z-x+t*(2*x-5*y+4*z-w+t*(3*(y-z)+w-x)))
                        for x,y,z,w in zip(a,b,c,d))
    yield keys[-1]


def blender(p):
    return p[0], -p[2], p[1]


def pivot(name, y):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location.z = y
    return obj


head = pivot("Head", 12.35)
body = pivot("Body", 0)


class Surface:
    """One indexed mesh per finish."""
    def __init__(self, name, parent=head, rough=.62, metal=0):
        self.name, self.parent, self.rough, self.metal = name, parent, rough, metal
        self.points, self.faces, self.colors = [], [], []

    def grid(self, rings, flip=False):
        first = len(self.points)
        for i, ring in enumerate(rings):
            start = len(self.points)
            for p, color in ring:
                self.points.append(blender(p))
                self.colors.extend(color)
            n = len(ring)
            if i:
                for j in range(n):
                    a, b = start+j, start+(j+1)%n
                    self.faces.append((a-n,a,b,b-n) if flip else (a-n,b-n,b,a))
        bottom = tuple(range(first,first+n))
        top = tuple(range(start,start+n))
        self.faces.extend([bottom if flip else bottom[::-1], top[::-1] if flip else top])

    def loft(self, keys, color, n=28, steps=3, shape=1):
        rings = []
        for y, cx, cz, rx, rz, light in interpolate(keys,steps):
            ring = []
            for j in range(n):
                a = tau*j/n
                p = (cx+rx*power(sin(a),shape), y, cz+rz*power(cos(a),shape))
                ring.append((p, shade(color,light)))
            rings.append(ring)
        self.grid(rings)

    def oval(self, center, size, color, n=18):
        x,y,z = center
        w,h,d = size
        keys = []
        for i in range(n//2+1):
            t = (i/(n//2)-.5)*(pi-.02)
            keys.append((y+h*sin(t),x,z,w*cos(t),d*cos(t),1))
        self.loft(keys,color,n,1)

    def tube(self, keys, color, n=8, steps=3, flat=1):
        samples = list(interpolate(keys,steps))
        pts = [V(k[:3]) for k in samples]
        rings = []
        u = V((0,0,1))
        for i, p in enumerate(pts):
            axis = (pts[min(len(pts)-1,i+1)]-pts[max(i-1,0)]).normalized()
            if abs(u.dot(axis)) > .999:
                u = axis.orthogonal()
            v = axis.cross(u).normalized()
            u = v.cross(axis)
            r = max(.0004,samples[i][3])
            ring = []
            for j in range(n):
                a = tau*j/n
                q = p+r*(u*cos(a)*flat+v*sin(a))
                ring.append((q, shade(color,1)))
            rings.append(ring)
        self.grid(rings)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        mesh.polygons.foreach_set('use_smooth', [True]*len(mesh.polygons))
        attr = mesh.color_attributes.new(name="Tint",type='BYTE_COLOR',domain='POINT')
        attr.data.foreach_set("color_srgb",self.colors)
        mat = bpy.data.materials.new(self.name)
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        shader = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
        shader.inputs['Roughness'].default_value = self.rough
        shader.inputs['Metallic'].default_value = self.metal
        tint = nodes.new("ShaderNodeVertexColor")
        tint.layer_name = 'Tint'
        tint.location = (-500,300)
        mat.node_tree.links.new(tint.outputs[0],shader.inputs['Base Color'])
        if self.name == "Espresso":
            shader.inputs['Alpha'].default_value = .66
        if self.name == "Skin":
            # Project the reference once so the UVs stay on the sculpt through every turn.
            uv = mesh.uv_layers.new(name="Portrait")
            coords = [portrait_uv(x, y) for x,z,y in self.points]
            uv.data.foreach_set("uv",[v for loop in mesh.loops for v in coords[loop.vertex_index]])
            image = nodes.new("ShaderNodeTexImage")
            image.image = bpy.data.images.load(str(out/"reference.png"))
            image.image.pack()
            image.location = (-430,-175)
            mat.node_tree.links.new(image.outputs[0],shader.inputs['Base Color'])
            mesh.color_attributes.remove(attr)
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name,mesh)
        bpy.context.collection.objects.link(obj)
        obj.parent = self.parent
        return obj


skin = (255,161,96)
face = Surface("Skin",rough=.79)
ears = Surface("Ears",rough=.77)
facial = Surface("Undercoat",rough=.91)
frames = Surface("Titanium",rough=.26,metal=.65)
glass = Surface("Espresso",rough=.19,metal=.2)
knit = Surface("Cashmere",body,.84)
hands = Surface("Hands",body,.71)
leather = Surface("Leather",body,.48)

# Jaw, cheekbones, temples and forehead. Keep a section table to fit the beard to the skin.
profile = list(interpolate([
    (-1.46,.06,.945,.08),(-1.39,.38,.749,.348),(-1.18,.843,.438,.698),
    (-.83,1.14,.11,1.08),(-.49,1.28,.03,1.22),(.02,1.33,0,1.26),
    (.63,1.26,-.04,1.21),(1.12,1.06,-.07,1.01),(1.48,.65,-.08,.64),(1.62,.04,-.08,.04)
],9))


def front(x,y):
    for (lo,*a),(hi,*b) in zip(profile,profile[1:]):
        if hi >= y:
            w,z,d = [m+(n-m)*(y-lo)/(hi-lo) for m,n in zip(a,b)]
            return z+d*sqrt(max(0,1-(x/w)**2))
    return 0


# Elliptical masks for sculpting the nose, sockets and ear cartilage.
def bell(x,y,w,h):
    return exp(-(x/w)**2-(y/h)**2)


def sat(x):
    return max(0,min(1,x))


# Two rows part at the lash line. Each lid continues into the cheek or brow
# on the same surface, including when a blink closes over the cornea.
eye_x, eye_y, eye_z = .542, .036, .902
rx, ry, rz = .397, .388, .232
slope = .305
aperture = .346
morphs = {}
# Cluster columns near both corners to preserve the round lid silhouette.
half = [i/82 for i in range(1,82) if abs(1.33*sin(i/82)-eye_x)>aperture+.008]
half += [asin((eye_x+aperture*cos(pi*i/60))/1.33) for i in range(61)]
angles = sorted([-a for a in half]+[0]+half)+[1+(tau-2)*i/70 for i in range(70)]


def smooth(t):
    t = sat(t)
    return t*t*(3-2*t)


def lid_point(a, upper, t, closed):
    inner = t < 0
    t = max(0,t)
    side = 1 if upper else -1
    distance = .5*t
    y0 = eye_y + side*distance
    w = remap_profile(y0,1)
    x = (w + (1.33-w)*(1-smooth((t-.36)/.64))*(1-smooth((abs(a)-.78)/.19)))*sin(a)
    dx = abs(x)-eye_x
    u = dx/aperture
    arch = max(0,1-u*u)**.515
    corner = .013*u
    open_y = (.302 if upper else -.276)*arch
    meeting = -.054*arch
    edge = (corner + open_y*(1-closed) + meeting*closed)*smooth((1.37-abs(u))/.34)
    y = y0 + edge*(1-t)
    z = front(x,y)
    # A shallow orbit blends into the bridge and the padded lower lid.
    orbital = bell(dx,y-eye_y,.385,.313)
    z -= .109*orbital*(1-smooth((t-.63)/.37))
    if abs(u)<1.17:
        hemisphere = max(0,1-(dx/rx)**2-((y-eye_y)/ry)**2)
        cornea = eye_z - slope*dx + rz*sqrt(hemisphere)
        outer = smooth((u-.39)/.61)
        bulge = .017+.016*exp(-((distance-.019)/.022)**2)+.066*outer
        bulge += .028*smooth((-u-.64)/.36)
        wrap = cornea + (-.014 if inner else bulge)
        # The soft maximum rounds off the join. Keep the corners flush.
        target = (z+wrap+sqrt((z-wrap)**2+.0011))*.5
        fit = 1-smooth(distance/.118)
        z += ((target-z)*(1-fit)+(wrap-z)*fit)*(1-smooth((abs(u)-1)/.17))
    return (x,y,z)


def remap_profile(y,index):
    for lo,hi in zip(profile,profile[1:]):
        if hi[0] >= y:
            return lo[index]+(hi[index]-lo[index])*(y-lo[0])/(hi[0]-lo[0])
    return profile[-1][index]


rings = []
for y,w,z,d in profile:
    if abs(y-eye_y) < .5:
        continue
    rings.append([((w*sin(a),y,z+d*cos(a)),shade(skin,1)) for a in angles])
split = sum(y<eye_y-.5 for y,*_ in profile)
# Extra rows close to each margin keep the lashes narrow in three-quarter view.
rows = [-.001,0,.013,.028,.052,.082,.118,.165,.22,.29,.37,.45,.54,.64,.75,.875,1]
for n,(upper,t) in enumerate([(False,t) for t in reversed(rows)]+[(True,t) for t in rows]):
    ring = []
    for j,a in enumerate(angles):
        if abs(a)<.99:
            point = lid_point(a,upper,t,0)
            x = point[0]
            u = (abs(x)-eye_x)/aperture
            if abs(u)<1.37:
                idx = (split+n)*len(angles)+j
                for amount,label in [(.5,"Half"),(1,"Blink")]:
                    key = label+("L" if x<0 else "R")
                    morphs.setdefault(key,[]).append((idx,blender(lid_point(a,upper,t,amount))))
        else:
            y = eye_y+(.5 if upper else -.5)*max(0,t)
            w,center,d = [remap_profile(y,ix) for ix in (1,2,3)]
            point = w*sin(a),y,center+d*cos(a)
        ring.append((point,shade(skin,1)))
    rings.insert(split+n,ring)
face.grid(rings)
# Open the lash line and share vertices wherever the two margins converge.
count = len(angles)
lash = (split+len(rows)-1)*count
del face.faces[lash:lash+count]
weld = {}
for j,a in enumerate(angles):
    if abs(a) < .99 and abs(1.33*abs(sin(a))-eye_x) <= aperture+.00001:
        continue
    for i in [0,1,2]:
        weld[lash+j+i*count] = lash+j-count
face.faces = [tuple(weld.get(i,i) for i in poly) for poly in face.faces]
face.faces = [tuple(dict.fromkeys(poly)) for poly in face.faces if len(set(poly))>=3]


# A rolled helix surrounds the inset concha. The ear turns outwards from the temple
# so the folds remain visible in profile. The lobe tapers into the side of the jaw.
for s in (-1,1):
    rings = []
    # radius, forward depth, occlusion
    shape = [(.002,-.142,.53),(.19,-.137,.57),(.36,-.112,.67),(.485,-.069,.76),
             (.55,-.005,.9),(.617,.069,.962),(.72,.121,1.018),(.814,.119,1.02),
             (.905,.082,1),(.98,.017,.962),(1,-.068,.92),(.96,-.142,.893),
             (.828,-.203,.89),(.597,-.241,.886),(.323,-.27,.83),(.002,-.278,.82)]
    for i,(r,depth,light) in enumerate(interpolate(shape,4)):
        ring = []
        for j in range(80):
            a = tau*j/80
            u,v = r*cos(a),r*sin(a)
            front_weight = sat((40-i)/9)
            # Pull the inner wall of the bowl towards the curved tragus.
            tragus = bell(u+.534,v-.011,.352,.287)*front_weight
            antihelix = bell(u-.295,v-.094,.153,.331)*front_weight
            lobe = bell(u+.006,v+.679,.68,.283)
            wall = 1-sat(abs(v)*.84)
            width = .465*(1+.075*v+.06*wall)
            across = width*u + .092*tragus + .033*v
            height = .474*v + .013*u - .028*lobe
            recess = bell(u+.085,v-.206,.427,.32)*front_weight
            bulge = depth + .113*tragus + .043*antihelix - .047*recess + .032*lobe
            # A local basis tilted toward the side, rather than a front-facing disc.
            tilt = .637
            x = 1.487 + across*cos(tilt) + bulge*sin(tilt)
            z = .338 - across*sin(tilt) + bulge*cos(tilt)
            q = (s*x,-.537+height,z)
            color = (255,165-24*recess,98-27*recess)
            ring.append((q,shade(color,light+.076*tragus+.026*antihelix-.122*recess+.04*lobe)))
        rings.append(ring)
    ears.grid(rings,flip=s==1)
# Continuous nose profile with flared nostril wings and two recessed nostrils.
rings = []
for y,w,d,light in interpolate([(-.492,.034,.017,.74),(-.461,.099,.085,.77),(-.443,.14,.132,.85),
                               (-.404,.154,.211,.92),(-.35,.124,.267,1),(-.274,.095,.189,1),
                               (-.166,.081,.072,1),(-.07,.064,.017,1),(.021,.06,.008,1)],5):
    ring=[]
    for j in range(56):
        a = tau*j/56
        x = w*sin(a)
        nostril = bell(abs(x)-.078,y+.432,.039,.022)*sat(4*cos(a))
        flare = bell(abs(x)-.113,y+.409,.039,.042)
        p = (x,y,front(x,y)-.012-.032*smooth((y+.346)/.262)+(d+.032*flare-.045*nostril)*cos(a))
        ring.append((p,shade((255,150,86),light-.61*nostril)))
    rings.append(ring)
face.grid(rings)

# Cupid's bow, the shadow of a crooked smile, and a rounded lower lip.
rings = []
for j in range(65):
    t = j/32-1
    x = .438*t
    seam = -.776 + .064*t*t + .031*t
    size = max(.001,1-t*t)**.68
    bow = .018*exp(-((abs(t)-.24)/.185)**2)
    ring = []
    for dy,dz,color in [(.102,-.017,(189,77,52)),(.057,.054,(190,76,45)),(.026,.078,(177,62,43)),
                        (.006,.075,(99,36,26)),(-.003,.061,(78,26,17)),(-.011,.086,(178,64,43)),
                        (-.035,.093,(239,117,78)),(-.062,.081,(253,143,93)),(-.082,.054,(248,131,84)),
                        (-.095,.019,(219,117,75)),(-.113,-.01,(237,145,86)),(0,-.045,skin)]:
        y = seam+size*(dy+(bow if dy>.02 else 0))
        ring.append(((x,y,front(x,y)+dz*size),shade(color,.98-.21*abs(t)**3)))
    rings.append(ring)
face.grid(rings,flip=True)

def remap(t, keys):
    for (a,b),(c,d) in zip(keys,keys[1:]):
        if t <= c:
            return b+(d-b)*sat((t-a)/(c-a))
    return keys[-1][1]


def portrait_uv(x,y):
    py = remap(y,[(-1.46,949),(-1.39,927),(-1.18,872),(-.98,821),
                  (-.776,770),(-.512,696),(-.354,660),(0,571),
                  (.398,477),(.587,432),(1.2,277),(1.62,222)])
    # Keep the outline inside the skin, especially as the jaw recedes.
    edge = remap(py,[(222,58),(283,121),(410,231),(545,290),(647,296),
                     (734,272),(793,254),(846,208),(873,175),(908,121),(930,79),(949,34)])
    a = abs(x)*231
    if a>.78*edge:
        a = .78*edge + .22*edge*(1-exp(-max(0,a-.78*edge)/(.22*edge)))
    px = 543+copysign(a,x)
    return px/1086,1-py/1448


# Facial hair grows in short, overlapping fans. Distance from skin follows the cheek profile.
whiskers = []
def tuft(path):
    whiskers.append([-1]+[round(value,4) for sample in path for value in sample])


for s in [-1,1]:
    def comb(keys):
        tuft([(s*x,y,front(x,y)+z,r) for x,y,z,r in interpolate(keys,3)])

    # Brows lift near the bridge then taper at the temples.
    for j in range(6):
        f = j/5-.5
        comb([(.218+.023*f,.481+.072*f,-.009,.014),(.278,.504+ .117*f,.035,.038),
              (.515,.564+.104*f,.032,.039),(.718,.582+.082*f,.025,.035),
              (.851,.558+.05*f,.034,.023),(.962,.455+.023*f,.018,.002)])
    # Moustache fibres sweep away from the philtrum.
    for j in range(4):
        f = j/3
        comb([(.011+.093*f,-.594+.029*f,-.011,.023),(.04+.118*f,-.655+.052*f,.055,.041),
              (.162+.082*f,-.695+.067*f,.066,.048),(.331,-.703+.046*f,.053,.035),
              (.446,-.666+.031*f,.01,.014)])
# Eye meshes have independent pivots so each pupil can turn behind the glass.
# The polar rings form the pupil, iris, limbal ring and sclera, in that order.
for s,name in [(-1,"EyeL"),(1,"EyeR")]:
    globe = Surface(name,rough=.32)
    rings = []
    zones = [(0.001,(15,9,10)),(.465,(18,11,9)),(.49,(53,33,23)),
             (.71,(83,48,30)),(.797,(47,31,25)),(.828,(31,20,20)),
             (.853,(208,181,157)),(1.05,(241,222,201)),(pi-.003,(185,136,104))]
    for (a0,c0),(a1,c1) in zip(zones,zones[1:]):
        n = max(1, round((a1-a0)*16))
        for i in range(n):
            angle = a0+(a1-a0)*i/n
            color = [a+(b-a)*i/n for a,b in zip(c0,c1)]
            ring = []
            for j in range(64):
                phi = tau*j/64
                p = (sin(angle)*cos(phi),sin(angle)*sin(phi),cos(angle))
                ring.append((p,shade(color,1)))
            rings.append(ring)
    globe.grid(rings,flip=True)
    obj = globe.finish()
    obj.location = blender((s*eye_x,eye_y,eye_z))
    obj.scale = (rx,rz,ry)

# The two lenses contain only tinted glass. Catchlights belong to the corneas.
gun = (49,45,46)
for s in [-1,1]:
    def lens(a,r):
        v = power(sin(a),.71)*r
        u = power(cos(a),.72)*r
        x = .625+.507*u+.046*v
        return s*x,.024+.372*v,1.393-.121*x*x-.047*r*r
    rings = []
    for i in range(14):
        r = (i+.01)/13.01
        ring = []
        for j in range(72):
            p = lens(tau*j/72,r)
            c = (48,32,28)
            ring.append((p,shade(c,1-.42*r*r)))
        rings.append(ring)
    # Back of the lens.
    for r in [1,.75,.32,.01]:
        ring = []
        for j in range(72):
            x,y,z = lens(tau*j/72,r)
            ring.append(((x,y,z-.039),shade((25,19,19),1)))
        rings.append(ring)
    glass.grid(rings,flip=s==1)
    frames.tube([(*lens(tau*j/64,1),.021) for j in range(65)],gun,8,1)
    frames.tube([(s*1.127,.184,1.183,.043),(s*1.217,.184,1.158,.046),
                 (s*1.312,.122,.922,.038),(s*1.412,.013,.302,.044),(s*1.426,-.12,.1,.049)],gun,8,4)
    frames.oval((1.176*s,.185,1.193),(.044,.045,.02),(187,180,167))
frames.tube([(-.587,.398,1.305,.014),(0,.398,1.351,.014),(.587,.398,1.305,.014)],gun)
frames.tube([(-.136,.174,1.337,.018),(-.081,.234,1.364,.017),(0,.247,1.37,.018),
             (.081,.234,1.364,.017),(.136,.174,1.337,.018)],gun)

# A dark interior in the deepest shade of the hair, behind the free curls.
facial.oval((0,.091,-.617),(1.658,1.624,1.354),(14,10,10),40)
facial.oval((0,.352,-.197),(1.392,1.349,1.107),(15,11,11),36)
guides = []


def lock(path, kind=0, *, long=False):
    """The renderer reconstructs the cross-section with a transported frame."""
    # Tuck the interior layers into the scalp but leave the outer tips free.
    # Smooth tight bends before constructing the cross sections.
    output = [float(kind)]  # 0 dark, 1 silver streaks, 2 loose end, 3 corkscrew
    for i in range(len(path)):
        t = i/(len(path)-1)
        x,y,z,r = [sum(v)/5 for v in zip(*(path[min(len(path)-1,max(0,i+k))] for k in (-2,-1,0,1,2)))]
        root = (1-t)**9
        buried = .24*root+(0 if kind==2 or long else .091)*t**10
        x,y,z = x*(1-buried), y*(1-buried), z*(1-buried)
        if kind != 2 and not long:
            # Lift any hanging ends along the back and under the ears.
            y += .172*smooth((-y-.31)/.93)*smooth((t-.725)/.266)
            # Leave room for the free outer curls without thinning the part.
            fall = smooth((sqrt(x*x+y*y)-1.44)/.56)*(1-smooth((z-.32)/.58))
            x *= 1-.048*fall
            y *= 1+.014*fall
        # Roll the lower silhouette inward where the long locks meet the neck.
        if long:
            rear = smooth((-z-.97)/.997)*smooth((-y-.79)/.967)
            y += rear*(.218+.047*cos(7*x))
            z += rear*.241
        # Keep low curls on the nape, with space to move behind the neck.
        nape = smooth((-y-1.11)/.79)*smooth((z+1.35)/1.31)
        z -= nape*(.515+.06*sin(i*.16))
        y += (.043 if kind>=2 else .118)*smooth((y-.85)/1.11)
        # A soft length limit keeps the silhouette above the collar.
        over = max(0.,-1.715-y)
        y += over*over/(over+.153)
        r *= (.12+.88*smooth(t*5.4))*(1-.96*t**(8.6 if kind==2 or long else 4.6))
        output.extend(round(v,4) for v in (x,y,z,r))
    guides.append(output)


# A family winds from the crown to the nape in one continuous curve.
# The lateral and radial oscillations are in quadrature. Neighbouring
# locks take turns crossing in front of one another as they descend.
for row,(count,edge,reach,thickness) in enumerate([
    (25,1.52,1.722,.123),(31,1.36,1.76,.092),(33,1.28,1.816,.072)
]):
    for j in range(count):
        fraction = (j+rnd(-.19,.19))/(count-1)
        az = edge+(tau-2*edge)*fraction
        sign = 1 if fraction<.5 else -1
        phase = row*1.67+3.4*sin(3*az)+rnd(-1.44,1.44)
        turns = 3.417+.497*sin(4*az)+rnd(-.53,.53)
        end = 2.827-.322*abs(sin(az))**3+rnd(-.091,.089)
        size = thickness*rnd(.85,1.18)
        amp = rnd(.179,.26)
        for sibling in range(2 if row else 1):
            path = []
            offset = sibling*rnd(.54,1.14)
            for i in range(101):
                t = i/100
                theta = .061+(end-.061)*t
                wave = phase+tau*turns*t+.37*sin(10*t+az)+offset
                a = az + sign*(.07*sin(theta*1.95+row)+.045*sibling)
                ripple = amp*(.39+.61*smooth(t/.291))*(1-.34*smooth((t-.84)/.16))
                radius = reach + .063*sin(12*t+phase) + ripple*cos(wave)-.537*(1-t)**5 - .144*abs(sin(az))**4
                cross = sign*(ripple*sin(wave)+.099*sin(7*t+phase))
                length = radius*sin(theta)+.063*sin(wave+.24)
                x = (length+.194*smooth((t-.615)/.389))*sin(a)+cross*cos(a)
                z = length*cos(a)-cross*sin(a)-.36
                y = .078+radius*cos(theta)+.111*sin(wave-.71)*sin(theta)
                # Flatten the last sweep at the nape and turn the ends up.
                hook = smooth((t-.89)/.11)
                drop = smooth((t-.57)/.304)
                y -= drop*(.213-.26*abs(sin(az))**3+.041*sin(3*phase))
                y += .16*hook
                # Keep the spiral visible from the back until the tips turn
                # inwards. Along the lower skull the curls fall more vertically.
                back = smooth((-cos(az)-.13)/.69)
                z += .273*drop - back*smooth((t-.53)/.39)*(.216-.193*hook)
                x += .264*back*drop*sin(a)
                z -= .072*sin(wave+.21)*back*drop
                x -= sign*.158*hook
                path.append((x,y,z,size*(1-.32*sibling)*(.91+.174*sin(wave)+.113*cos(15*t+phase))))
            # Keep each tip lifted on the return, regardless of the phase
            # reached by the longer spiral above it.
            low = min(p[1] for p in path[79:93])
            lift = .186+.048*sin(phase+az)
            for i in range(84,101):
                u = (i-84)/16
                x,y,z,r = path[i]
                angle = pi*(u-.5)
                y += (low+lift*(1-cos(angle))-y)*smooth(u*2)
                path[i] = (x+sign*.09*sin(angle)*smooth(u*2),y,z-.11*sin(pi*u),r)
            lock(path, j%8==3 and sibling==0 and row!=0, long=True)

# Two soft, asymmetric S-waves framing the face. The silver is concentrated
# on the outer ridges over the temples and along the part.
for s in [-1,1]:
    for j in range(10):
        t = j/9
        phase = j*.537+s
        keys = [(-.122+.275*t,1.2+.181*t,.506-.947*t,.087),
                (.245,1.563+.354*t,.931-1.42*t,.182),
                (.673,1.449+.272*t,.954-1.25*t,.168),
                (.992,1.178+.285*t,.814-1.17*t,.157),
                (1.42,.907+.284*t,.715-1.12*t,.159),
                (1.475+.246*t,.5+.13*t,.47-.94*t,.166),
                (1.789+.074*t,.278+.151*t,.296-.737*t,.126),
                (1.798,.068+.049*t,-.211-.655*t,.084),
                (1.516,-.172,-.31-.63*t,.002)]
        path = []
        for i,(x,y,z,r) in enumerate(interpolate(keys,8)):
            u = i/64
            path.append((s*x+.063*sin(u*16+phase),y+.092*cos(u*18+phase),
                         z+.123*sin(phase+u*18),r*(.94+.14*cos(u*18+phase))))
        lock(path, j in [1,4,8])

    # The curls behind the ears loop just below the earlobes and narrow at the nape.
    for j in range(12):
        f = j/11
        phase, turns = .64+j*.36+rnd(-.21,.21), 11.6+.82*sin(5*f)+rnd(-.31,.31)
        path = []
        for i in range(49):
            t = i/48
            a = phase+t*turns
            x = 1.346 + .427*sin(pi*t) - .97*f*t + .208*cos(a)
            y = .692 - (1.893+.548*f)*t + .174*sin(a)
            z = -.34 + .332*sin(a+.7)+.347*cos(f*pi)
            path.append((x*s,y,z,.092*(1-t**4)+.032))
        lock(path,j in (2,9))

    # Each outer curl lifts away from the core, turns through a loose C,
    # then curls upward. Offset the two sides slightly.
    for j in range(22):
        theta = .133 + j*.135 + rnd(-.044,.044) + .022*s
        width = rnd(.117,.188)
        reach = 1.974+.106*sin(theta)+rnd(-.111,.048)-.202*smooth((theta-1.82)/.98)
        reach += .065*smooth((theta-.28)/.32)*(1-smooth((theta-1.23)/.33))
        depth = rnd(-1.05,-.178)
        phase = rnd(-.23,.23)
        turn = rnd(8.15,9.53)
        path = []
        for i in range(81):
            t = i/80
            # The root follows the fall of the hair. The end winds back
            # around an oblique axis, leaving air between it and the scalp.
            a = theta - .27*(1-smooth(t/.535))-.214*(1-t)**1.58+.048*(t-.68)
            # Bend beyond the bottom of the curl, returning the tip up against
            # the fall of the lock. Keep the end outside its dense base.
            twist = turn*(t-.618)+phase
            hook = smooth((t-.725)/.26)
            normal = reach + width*cos(twist) + .136*hook - .414*(1-t)**3
            along = width*(.74+.24*t)*sin(twist) + .042*sin(2*twist+theta)*sin(pi*t)
            x = normal*sin(a)+along*cos(a)
            y = normal*cos(a)-along*sin(a) + .137*hook
            z = depth+.154*sin(pi*t)+.165*sin(twist+.69)+.226*(t-.56)+.227*hook
            sweep = 1-smooth((theta-.45)/.679)
            z = z*(1-sweep)+(.749-1.49*t+.103*cos(twist))*sweep
            y -= .044*sweep*hook
            path.append((x*s,y+.044,z,.041+.017*sin(pi*t)))
        lock(path,2)

    # Root lift and an S bend just above each temple. Follow the skull back
    # at the outer curl instead of terminating above the glasses.
    for j in range(5):
        path = []
        if s < 0:
            keys = [(-.174,1.173,.603,.078),(.213,1.553,1.051,.156),(.598,1.58,1.091,.157),
                    (.816,1.217,1.015,.145),(1.013,.968,.913,.135),
                    (1.465,.862,.914,.138),(1.502,.411,.753,.121),
                    (1.86,.374,.296,.074),(1.833,.721,-.085,.055),(1.536,.583,-.231,.031)]
        else:
            keys = [(-.311,1.169,.571,.068),(.013,1.558,1.044,.149),(.512,1.649,1.066,.191),
                    (.828,1.291,1.027,.174),(1.032,.944,.981,.144),
                    (1.438,.988,.701,.147),(1.622,.479,.655,.137),
                    (1.841,.29,.211,.085),(2.003,.557,-.097,.068),(1.832,.73,-.256,.033)]
        for i,(x,y,z,r) in enumerate(interpolate(keys,8)):
            u = i/72
            path.append((s*x+.059*sin(17*u+j),y+.061*cos(17*u+j+s)+.091*j,
                         z-.196*j+.053*sin(u*15+j),r))
        lock(path,j==0 or j==3)
# Smaller S curls swept off the temples and in front of the sideburns.
for s in [-1,1]:
    for j in range(4):
        keys = [(.393,1.336,.701,.094),(.747,1.351,.928,.124),
                (.974,.945,.978,.127),(1.291,.755,.835,.138),
                (1.354,.411,.671,.133),(1.584,.192,.513,.117),
                (1.88,.216,.266,.102),(1.946,-.147,.14,.088),
                (1.669,-.328,-.189,.028)]
        path = []
        for i,(x,y,z,r) in enumerate(interpolate(keys,8)):
            f = i/64
            path.append((s*(x+.088*j+.043*sin(f*16+j)),
                         y+.085*j+.073*cos(f*21+1.3*j),z-.149*j+.039*sin(16*f),r))
        lock(path,j==0 and s<0)
# A staggered front part with roots hidden in the scalp.
for j in range(5):
    keys = [(-.299,1.203,.602,.062),(-.064,1.479,.998,.166),
            (.376,1.577,1.02,.148),(.742,1.273,.978,.162),
            (.929,1.048,.82,.144),(1.236,1.012,.806,.106),
            (1.572,1.127,.37,.09),(1.423,1.25,-.02,.036)]
    path = [(x-.046*j+.046*sin(i*.27+j),y+j*.081+.061*cos(i*.19+j),z-.19*j-.42*(j/4)**2*smooth(i/27),r)
            for i,(x,y,z,r) in enumerate(interpolate(keys,8))]
    lock(path,j==1)

# The first row lifts off the forehead into the same S wave on each side.
# Shorter, overlapping locks fill the part without exposing the scalp.
for s in (-1,1):
    for j in range(8):
        f = j/7
        keys = [(-.054+.735*f,1.207-.217*f*f,.678+.09*f,.032),
                (.044+.779*f,1.376-.231*f*f,.917,.108),
                (.273+.719*f,1.46-.445*f*f,.982-.116*f,.13),
                (.626+.566*f,1.342-.531*f,.93-.093*f,.146),
                (.948+.349*f,1.021-.46*f,.806-.121*f,.129),
                (1.356+.163*f,.817-.55*f,.694-.212*f,.104),
                (1.613,.461-.529*f,.36-.394*f,.065)]
        path = [(s*x,y+.039*cos(.216*i+f*3+s),z-.058+.031*sin(.24*i+f*2+s),r)
                for i,(x,y,z,r) in enumerate(interpolate(keys,8))]
        lock(path,j in (2,6))

# A back-swept layer at the crown covers the transition into the whorl.
for j in range(11):
    f = j/10
    x = (f-.5)*2.12
    keys = [(x*.27,1.45,.49,.07),(x*.59,1.774,.315,.142),
            (x*.825,1.948-.175*x*x,-.23,.193),(x,1.806-.19*x*x,-.765,.193),
            (x+.18,1.66-.18*x*x,-1.364,.165),(x+.09,1.242,-1.575,.141),
            (x-.046,.907,-1.433,.062)]
    lock([(a+.088*sin(i*.225+f*3),b+.051*cos(i*.31+f*6),c,r)
          for i,(a,b,c,r) in enumerate(interpolate(keys,8))],j==2)

# Face-framing curls turn up and away from the head on their final half-turn.
# A second thinner ribbon follows each broad sweep, separating near the tip.
for s in (-1,1):
    for j in range(2):
        paths = [
            [(.19,1.22,.55),(.39,1.623,1.106),(.883,1.528,1.021),
             (1.134,1.132,.875),(1.593,1.034,.718),(1.717,.669,.609),
             (1.934,.398,.446),(2.133,.399,.108),(2.176,.599,-.066),
             (2.104,.743,-.034),(1.998,.776,-.064)],
            [(1.031,1.102,.48),(1.417,1.226,.651),(1.912,.972,.423),
             (1.853,.579,.264),(1.766,.132,.124),(2.041,-.129,.011),
             (2.258,-.074,-.183),(2.253,.203,-.332),(2.128,.311,-.385)],
            [(1.238,.197,-.74),(1.607,.121,-.451),(1.843,-.406,-.429),
             (1.713,-.838,-.207),(1.702,-1.11,.061),(1.919,-1.098,.201),
             (2.096,-1.031,.179),(2.093,-.903,.04),(1.995,-.865,-.111)],
            [(1.321,.036,-.791),(1.722,-.451,-.618),(1.57,-.855,-.331),
             (1.209,-1.063,.008),(1.278,-1.389,.127),(1.534,-1.492,.185),
             (1.778,-1.413,.179),(1.771,-1.242,.105),(1.594,-1.202,.024)],
            [(1.557,-.165,-.646),(1.433,-.811,-.561),(1.05,-1.172,-.113),
             (.888,-1.501,.018),(1.062,-1.708,.148),(1.268,-1.709,.186),
             (1.369,-1.574,.191),(1.314,-1.435,.128)],
        ]
        for k,keys in enumerate(paths):
            path = []
            for i,(x,y,z) in enumerate(interpolate(keys,8)):
                t = i/(8*(len(keys)-1))
                offset = .07*sin(3.43*k+s*1.03+13*t)
                path.append((s*(x+.74*offset-.049*j-.046*smooth((x-1.6)/.49)),y+.054*s*cos(4*t+k)+.049*j,
                             z-.132*j+.079*sin(12*t+k),(.051-.027*j)*(1-.737*t**3)))
            lock(path,2)

# A few exposed corkscrews wind around a descending axis. Horizontal
# turns circle the shaft even at mid-length, where a wave would flatten.
for j in range(13):
    az = 1.154 + j*(tau-2.308)/12 + .066*sin(4*j)
    side = 1 if j<6 else -1
    amp = .197+.039*sin(4.32*j)
    turns = 5.005+1.13*cos(j*2.63)
    phase = 2.71*sin(j*1.67)+.61*j
    for sibling in range(2):
        path = []
        for i in range(169):
            t = i/168
            angle = phase+turns*tau*t+.529*sin(14*t+j)+.319*sin(21*t+phase)+sibling*.383
            axis = az+.144*sin(t*5.31+j)+.078*cos(11*t+phase)+.043*sibling
            # The centre line follows the rounded crown, then descends.
            y = 1.797 - (3.461-.27*abs(sin(az))**3)*t+.142*cos(t*8.46+j*4.62)
            radius = 1.951 - .842*((y-.106)/1.982)**2 - .438*(1-t)**8 + .099*sin(j*4.3+t*9)
            radius -= .109*abs(sin(az))**3 + .047*sibling
            winding = amp*(.58+.42*smooth(t/.19))*(1+.211*sin(16*t+j))
            along = side*winding*sin(angle)+.092*sin(15*t+phase)
            outwards = radius+winding*cos(angle)*(.83+.19*sin(7*t+phase))
            x = outwards*sin(axis)+along*cos(axis)
            z = outwards*cos(axis)-along*sin(axis)-.364
            h = y + .094*cos(angle+.16+.439*sin(16*t+phase))
            # Finish with the rising half of a turn, exposing the tapered tip.
            if t>.902:
                f = (t-.902)/.098
                bottom = -1.791+.393*abs(sin(az))**3
                h += (bottom+.183*((f-.38)/.62)**2-h)*smooth(f/.51)
            path.append((x,h,z,(.067-.034*sibling)*(.93+.175*cos(angle+.7)+.143*sin(17*t+j))))
        lock(path,3,long=True)

# The leading wave rises out of the part, turns over, then scoops
# back up at the temple. The two sides break at different heights.
for side in (-1,1):
    if side > 0:
        keys = [(-.211,1.105,.62,.045),(-.13,1.312,.884,.111),
                (-.138,1.556,1.193,.163),(.094,1.694,1.247,.177),
                (.484,1.691,1.252,.197),(.677,1.502,1.292,.164),
                (.749,1.122,1.225,.146),(1.025,.931,1.141,.143),
                (1.419,1.027,.894,.132),(1.588,.756,.719,.101),
                (1.721,.436,.449,.094),(1.951,.473,.101,.064),
                (1.899,.683,.025,.025)]
    else:
        keys = [(-.079,1.098,.617,.033),(.131,1.336,.888,.084),
                (.301,1.461,1.162,.134),(.54,1.531,1.221,.145),
                (.762,1.389,1.202,.147),(.93,1.157,1.151,.147),
                (1.171,1.014,1.092,.142),(1.393,.893,.972,.132),
                (1.472,.692,.815,.117),(1.489,.395,.654,.122),
                (1.693,.255,.481,.105),(1.894,.398,.19,.068),
                (1.811,.568,.036,.034)]
    for j in range(4):
        path = []
        for i,(x,y,z,r) in enumerate(interpolate(keys,8)):
            t = i/(8*(len(keys)-1))
            a = 14*t+1.6*j+side
            path.append((side*(x+.046*sin(a)+.045*j),
                         y+.054*cos(a)+.025*j,z-.079*j+.051*sin(a+1.7),
                         r*(1-.12*j)))
        lock(path,j==0)

# Graduated undercurl rolls out from just behind the leading ridge.
for j in range(5):
    f = j/4
    keys = [(-.14+.41*f,1.111,.63,.039),(-.087+.44*f,1.293-.053*f,.941,.098),
            (.064+.356*f,1.434-.112*f,1.182,.128),(.341+.202*f,1.49-.106*f,1.276,.125),
            (.585+.113*f,1.368-.148*f,1.264,.126),(.703+.074*f,1.106-.078*f,1.207,.113),
            (.919+.123*f,.885-.084*f,1.123,.111),(1.312+.039*f,.923-.096*f,.967,.094),
            (1.517,.697,.814,.094),(1.558,.398,.685,.063),(1.891,.331,.277,.064),
            (1.943,.494,.124,.045)]
    path = [(x+.026*sin(i*.158+j),y+.027*cos(i*.21+j),z+.034*sin(i*.183+j)-.121*f,r)
            for i,(x,y,z,r) in enumerate(interpolate(keys,8))]
    lock(path,j==1)

# A narrow curl separates over the crest and rejoins the temple wave.
keys = [(-.127,1.112,.627,.023),(-.088,1.362,.993,.067),
        (-.219,1.676,1.156,.098),(-.065,1.879,1.071,.099),
        (.263,1.913,.976,.113),(.619,1.739,1.121,.102),
        (.842,1.448,1.258,.092),(.925,1.182,1.265,.082),
        (1.098,1.122,1.116,.064),(1.359,1.186,.966,.074),
        (1.627,.931,.728,.068),(1.641,.675,.473,.032)]
for j in range(3):
    path = [(x-.046*j+.042*sin(.18*i+j),y+.033*cos(.245*i+j)-.041*j,
             z-.105*j+.058*cos(i*.147+j),r)
            for i,(x,y,z,r) in enumerate(interpolate(keys,8))]
    lock(path,j==0)

# Lift the crest away from the crown. The back half rolls into the
# next wave so the part stays rounded in profile.
for j in range(5):
    f = j/4
    keys = [(-.038,1.193,.689,.048),(-.222,1.481,1.012,.07),
            (-.243+.124*f,1.821,1.085-.14*f,.099),
            (-.097+.221*f,1.975,.788-.217*f,.113),
            (.198+.287*f,2.021,.383-.492*f,.105),
            (.508+.292*f,1.964,.246-.549*f,.097),
            (.707+.198*f,1.819,.332-.598*f,.098),
            (1.012,1.611,.581-.329*f,.137),(1.344,1.63,.457-.361*f,.117),
            (1.545,1.356,.382-.324*f,.09),(1.673,1.116,.13-.363*f,.056)]
    path = [(x+.046*sin(i*.157+j),y+.061*sin(.191*i+.964*j)-.035*f,
             z+.047*cos(i*.154+j),r)
            for i,(x,y,z,r) in enumerate(interpolate(keys,8))]
    lock(path,j==1)
    if j in (0,2,3):
        lock([(x-.078+.054*j,y+.214+.063*sin(i*.168+j),z-.061*j,r*.152)
              for i,(x,y,z,r) in enumerate(path)],2)

# Loose curls wind around a path from the crown down the sides.
for j in range(32):
    az = 1.014 + j*(tau-2.028)/31 + rnd(-.042,.042)
    side = 1 if az < pi else -1
    phase = rnd(0,tau)
    start = rnd(-.25,.182)
    end = rnd(1.065,2.62)
    amp = rnd(.119,.187)
    turns = 1.8*end+rnd(-.19,.27)
    radius = rnd(1.941,2.069)
    size = rnd(.034,.061)
    path = []
    for i in range(81):
        t = i/80
        theta = start+(end-start)*t
        angle = tau*turns*t+phase+.38*sin(13*t+phase)
        a = az+side*(.142*sin(4*t+phase)+.079*sin(12*t+phase))
        spiral = amp*(.77+.23*sin(12*t+phase))
        r = radius-.546*(1-t)**5+spiral*cos(angle)+.056*sin(8*t+phase)
        w = spiral*sin(angle)
        d = r*sin(theta)+.45*w*cos(theta)
        x = d*sin(a)+side*w*cos(a)
        y = .098+r*cos(theta)-.45*w*sin(theta)
        z = d*cos(a)-.36-side*w*sin(a)-.079*sin(theta)**2
        path.append((x,y,z,size*(.94+.215*cos(angle+.38))))
    lock(path,2)

# Small wisps rise out of the part and roll backward, keeping air
# between the crown and the tips. Their roots stay inside the volume.
for j in range(18):
    side = (-1,1)[j%2]
    phase = j*2.39
    x0 = rnd(.048,.87)
    size = rnd(.023,.064)
    path = []
    for i in range(65):
        t = i/64
        theta = -.736+1.86*t
        twist = t*15.3+phase
        x = side*(x0+.204*sin(twist)+.25*t)
        r = 2.159-.222*x*x+.195*cos(twist)-.483*(1-t)**5
        z = .022-r*sin(theta)+.165*sin(twist)
        y = r*cos(theta)+.04*sin(8*t+phase)
        path.append((x,y,z,size*(.87+.28*cos(twist+.45))))
    lock(path,2)

# Small returning hooks following the perimeter above and below each ear.
for side in (-1,1):
    for j in range(13):
        a = .734+j*.146+rnd(-.039,.039)
        centre = rnd(2.085,2.193)-.117*(1-smooth((a-.705)/.387))-.082*smooth((a-1.88)/.56)
        width = rnd(.157,.243)
        z0 = rnd(-.691,-.137)
        phase = rnd(-.44,.44)
        path = []
        for i in range(57):
            t = i/56
            angle = 8.48*(t-.694)+phase
            u = a-.52*(1-t)**2.1
            r = centre+width*cos(angle)-.446*(1-t)**4
            along = -1.14*width*sin(angle)
            x = side*(r*sin(u)+along*cos(u))
            y = r*cos(u)-along*sin(u)+.17*t**4
            z = z0+.187*cos(angle+.93)+.28*t
            path.append((x,y,z,.037*(1-.50*t*t)))
        lock(path,2)

# A few lighter, loosely wound ends catch backlight at the nape.
for j in range(19):
    az = 2.27+j*.096
    tilt = rnd(-.096,.096)
    start = rnd(.23,.671)
    end = rnd(1.71,2.596)
    turns = rnd(2.15,3.291)
    radius = rnd(1.926,2.081)
    phase = j*1.72
    path = []
    for i in range(73):
        t = i/72
        theta = start+(end-start)*t
        a = az+tilt*sin(9*t+phase)
        twist = tau*turns*t+phase+.281*sin(12*t)
        r = radius+.192*cos(twist)-.481*(1-t)**4
        d = r*sin(theta)-.253*sin(twist)*cos(theta)
        x = d*sin(a)+.166*cos(twist+.69)*cos(a)
        y = .074+r*cos(theta)+.253*sin(twist)*sin(theta)
        z = d*cos(a)-.383-.166*cos(twist+.69)*sin(a)
        path.append((x,y,z,.041*(1-.45*t*t)))
    lock(path,2)

# Sweep from the temples back into the crown, with a loose curl at the ridge.
for side in (-1,1):
    for j in range(5):
        f = j/4
        keys = [(.241,1.257,.658,.04),(.348,1.641,1.079,.057),
                (.679,1.759,1.109,.064),(.956,1.579,.927,.083),
                (1.151,1.398,.744,.083),(1.223,1.477,.451,.084),
                (1.417,1.471,.178,.081),(1.648,1.367,.161,.068),
                (1.746,1.071,.122,.061),(1.869,.991,-.175,.055),
                (1.75,1.074,-.404,.031)]
        path = []
        for i,(x,y,z,r) in enumerate(interpolate(keys,8)):
            a = i*.163+j*.862+side
            path.append((side*(x-.143*f+.072*cos(a)),y+.16*f+.084*sin(a),
                         z-.427*f+.106*cos(a+.632),r*(1-.39*f)))
        lock(path,2)

# Fine baby hairs leave the forehead before joining the lifted roots.
# Their short length keeps them fixed at the part.
for s in [-1,1]:
    for j in range(13):
        f = j/12
        x = f*1.092
        y = 1.257-.552*f**2.78+.027*sin(f*8.14+s)
        z = front(x,y)
        keys = [(x,y-.012,z-.029,.009),
                (x+.035+.057*f,y+.068,z+.064,.056),
                (x+.142+.056*f,y+.188-.151*f,z+.123,.081),
                (x+.158+.119*f,y+.259-.292*f,z+.033,.055),
                (x+.271,y+.235-.29*f,z-.203,.023)]
        whiskers.append([-2]+[round(value,4) for x1,y1,z1,r in interpolate(keys,5)
                             for value in (x1*s,y1,z1,r)])
head["profile"] = json.dumps(profile)
head["groom"] = json.dumps(guides+whiskers,separators=(',',':'))


# High collar with rolled edges, ribbing, gathered cuffs, pinched waist, slouchy trousers.
black = (33,31,34)
hands.loft([(9.75,0,0,.32,.32,.82),(10.2,0,0,.265,.279,.95),
            (10.72,0,0,.256,.29,.82),(11.31,0,0,.34,.36,.56),(11.61,0,0,.36,.37,.57)],skin)
# Chest leads the waist, with the shoulder blades set back under the collar.
knit.loft([(7.15,0,-.045,.93,.69,.65),(7.24,0,-.04,1.015,.75,1),(7.39,.01,-.025,.97,.702,.96),
           (7.48,.015,0,.92,.674,.78),(7.63,.02,.02,.958,.72,1),(7.93,-.016,.055,.94,.691,.93),
           (8.42,0,.058,1.018,.753,1),(8.91,0,.042,1.171,.829,1),(9.19,0,-.008,1.27,.785,1),
           (9.43,0,-.05,1.31,.662,1),(9.63,0,-.06,1.14,.55,1),
           (9.842,0,-.01,.569,.388,.8),(9.88,0,0,.31,.32,.58)],black,48,4)
knit.loft([(9.76,0,0,.453,.369,.56),(9.835,0,0,.56,.452,1),(9.96,0,0,.479,.42,.91),
           (10.19,0,0,.439,.41,1),(10.263,0,0,.424,.397,.91),(10.247,0,0,.331,.314,.54),
           (10.102,0,0,.298,.299,.42)],black,48,3)
for j in range(90):
    a = tau*j/90
    knit.tube([(w*sin(a),y,h*cos(a),.008) for y,w,h in [(9.81,.535,.44),(9.86,.55,.451),
              (9.96,.48,.42),(10.17,.44,.407),(10.25,.419,.391)]],(41,38,40),4,2)
cloth = (48,45,46)
def trousers(surface, s):
    # Each complete leg opens into half the waistband. The inner edge
    # runs along the crotch until it divides into the front and back seams.
    n = 40
    rows = []
    for y,cx,cz,w,d,light in interpolate([
            (.914,.966,0,.419,.406,.77),(1.091,.936,0,.525,.505,1),
            (1.29,.909,-.024,.496,.473,.71),(1.43,.876,-.047,.557,.558,1),
            (1.62,.83,-.06,.498,.484,.91),(1.82,.848,-.073,.464,.486,.89),
            (2.59,.806,-.102,.546,.626,1),(3.113,.764,-.054,.517,.571,.94),
            (3.415,.739,.041,.483,.503,.86),(3.672,.724,.129,.505,.547,1),
            (4.11,.698,.12,.527,.578,.98),(5.18,.625,.04,.58,.702,1),
            (5.66,.594,-.018,.574,.754,1),(6.02,.569,-.074,.569,.795,.98)],4):
        row = []
        for j in range(n+1):
            t = j/n
            a = tau*t-pi/2
            # Open up the inseam progressively toward the hip.
            f = smooth((y-5.22)/.8)
            x = cx+w*power(sin(a),.91)
            z = d*power(cos(a),.91)
            x += f*(1.138*sin(pi*t)**1.65-x)
            z += f*(d*power(sin(tau*t),.78)-z)
            row.append((s*x,y,cz+z,light*(1-.23*f*(1-sin(pi*t))**6)))
        rows.append(row)
    for y,w,cz,d,h,light in list(interpolate([
            (6.02,1.138,-.074,.795,0,.98),(6.16,1.133,-.106,.812,.4,1),
            (6.39,1.11,-.126,.85,.79,1),(6.58,1.087,-.121,.837,1,1),
            (6.8,1.05,-.09,.79,1,1),(7.025,.99,-.055,.726,1,.95),
            (7.2,.931,-.04,.677,1,.86)],4))[1:]:
        row = []
        for j in range(n+1):
            t = j/n
            x = w*sin(pi*t)**(1.65-.74*h)
            z = d*power(cos(pi*(t*(2-h)-.5*(1-h))),.78+.13*h)
            row.append((s*x,y,cz+z,light*(1-.23*(1-h)*(1-sin(pi*t))**6)))
        rows.append(row)
    for i,row in enumerate(rows):
        for j,(x,y,z,light) in enumerate(row):
            a = len(surface.points)
            surface.points.append(blender((x,y,z)))
            surface.colors.extend(shade(cloth,light))
            if i and j:
                quad = (a-n-2,a-n-1,a,a-1)
                surface.faces.append(quad if s>0 else quad[::-1])
    surface.faces.append(tuple(range(n))[:: -s])
    surface.faces.append(tuple(range(len(surface.points)-n-1,len(surface.points)))[::s])


leather.loft([(6.921,0,-.07,1.012,.749,.8),(6.956,0,-.07,1.031,.768,1),
              (7.16,0,-.044,.986,.723,.94),(7.204,0,-.04,.966,.7,.76)],(27,24,24),48)
leather.oval((0,7.056,.69),(.103,.087,.033),(114,98,79))
leather.tube([(0,6.94,.681,.019),(0,6.69,.706,.021),(.015,6.49,.718,.017),(.11,6.39,.706,.009)],(26,24,26))

limbs = []
for s in [-1,1]:
    side = "L" if s>0 else "R"
    sleeve = Surface("Sleeve"+side,body,.84)
    hand = Surface("Arm"+side,body,.71)
    leg = Surface("Trouser"+side,body,.86)
    shoe = Surface("Boot"+side,body,.51)
    limbs.extend([sleeve,hand,leg,shoe])
    def mirrored(surface,keys,tint,shape=1):
        surface.loft([(y,s*x,z,w,d,light) for y,x,z,w,d,light in keys],tint,32,4,shape)
    mirrored(sleeve,[(6.921,1.65,.095,.284,.268,.64),(7.01,1.644,.075,.344,.335,1),
                   (7.241,1.624,.018,.35,.36,1),(7.3,1.63,.009,.426,.413,.97),
                   (7.41,1.62,-.016,.386,.362,.71),(7.518,1.599,-.036,.452,.435,1),
                   (7.63,1.571,-.064,.399,.399,.83),(7.763,1.555,-.084,.465,.456,1),
                   (7.887,1.54,-.093,.395,.382,.73),(8.05,1.485,-.095,.424,.45,1),
                   (8.32,1.444,-.079,.407,.453,1),(8.937,1.288,-.047,.438,.52,1),
                   (9.306,1.149,-.052,.404,.479,1),(9.53,1.084,-.056,.263,.336,1),
                   (9.612,1.035,-.054,.076,.153,1)],black)
    # Taper through the wrist, widening across the knuckles. Palm faces inward.
    mirrored(hand,[(5.49,1.694,.341,.096,.217,.91),(5.556,1.694,.339,.133,.28,1),
                   (5.715,1.681,.337,.147,.276,1),(5.88,1.683,.338,.145,.218,1),
                   (6.042,1.685,.303,.14,.164,.99),(6.34,1.687,.235,.185,.196,1),
                   (6.8,1.656,.124,.247,.269,.96),(7.14,1.62,.041,.242,.226,.73)],skin,.88)
    # Stagger the knuckles and fan the fingertips around the middle finger.
    for k,(z,length,r) in enumerate([(.134,.385,.062),(.267,.49,.071),(.41,.537,.075),(.551,.482,.071)]):
        x = [1.667,1.696,1.71,1.689][k]
        y = 5.595 if k==0 else 5.57
        dz = (k-1.6)*.05
        def finger(t,dx,radius):
            return (s*(x+dx),y-length*t,z+dz*t,r*radius)
        hand.tube([finger(-.18,-.008,.94),finger(.08,.001,1.09),
                   finger(.33,0,.96),finger(.47,-.004,1.01),
                   finger(.72,-.016,.86),finger(.84,-.024,.88),
                   finger(.94,-.035,.71),finger(1,-.04,.22)],skin,12,3,.94)
        hand.oval((s*(x+.029),y-length*.857,z+dz*.857),(.013,.044,.036),(255,185,140),12)
    hand.tube([(s*1.654,5.864,.383,.098),(s*1.595,5.762,.476,.131),
               (s*1.54,5.648,.608,.098),(s*1.525,5.579,.714,.084),
               (s*1.504,5.51,.789,.081),(s*1.496,5.468,.818,.023)],skin,14,4)
    # Back of calf falls behind the shin. The seat blends into the upper thigh.
    trousers(leg,s)
    # Welt pockets follow the curvature of the seat, with a recessed opening.
    for y,r,tint in [(6.59,.037,(60,56,55)),(6.626,.019,(24,22,23))]:
        knit.tube([(s*x,y+.1*(x-.5),z,r) for x,z in
                   [(.214,-.948),(.382,-.921),(.53,-.874),(.683,-.799),(.81,-.712)]],tint)
    for z in [.541,-.669]:
        mirrored(leather,[(6.893,.594,z,.049,.048,.9),(7.211,.594,z+.024,.049,.054,1)],cloth)
    # Low-profile shoe, with a slim welt and a narrower heel than toe.
    mirrored(shoe,[(.02,1.021,.239,.504,.839,.74),(.06,1.021,.239,.536,.866,1),
                   (.17,1.021,.239,.531,.865,1),(.2,1.021,.239,.512,.859,.7)],(29,27,28),.74)
    mirrored(shoe,[(.188,1.021,.235,.51,.851,.75),(.31,1.018,.226,.506,.841,1),
                   (.421,1.009,.193,.49,.79,1),(.57,.991,.077,.455,.651,1),
                   (.788,.971,.004,.424,.527,.93),(1.136,.962,0,.375,.416,.7)],(40,37,38),.83)
    for k in range(5):
        y,z = .474+.058*k,.86-.079*k
        shoe.tube([(s*(1.008+x-.008*k),y-.053*abs(x),z-.3*abs(x),.019)
                   for x in [-.233,0,.233]],(22,21,24))
    mirrored(shoe,[(.196,1.016,-.547,.256,.078,.76),(.342,1.01,-.543,.244,.079,1),
                   (.554,.997,-.522,.17,.061,1),(.701,.982,-.495,.136,.049,.89)],(53,48,46))
    for k,(x,z,y) in enumerate(shoe.points):
        shoe.points[k] = (s*(.99+(s*x-.99)*(.933-.097*z)-.052*z),z,y)

for surface in [face,ears,facial,frames,glass,knit,hands,leather,*limbs]:
    obj = surface.finish()
    if surface.name.startswith("Arm"):
        # Fuse the thenar pad, palm and phalanges into one smooth skin.
        bpy.context.view_layer.objects.active = obj
        obj.data.remesh_voxel_size = .012
        obj.data.use_remesh_preserve_attributes = True
        bpy.ops.object.voxel_remesh()
        for kind, settings in [("SMOOTH", dict(factor=.74, iterations=7)),
                               ("DECIMATE", dict(ratio=.16))]:
            modifier = obj.modifiers.new(kind,kind)
            for key, value in settings.items():
                setattr(modifier,key,value)
            bpy.ops.object.modifier_apply(modifier=modifier.name)
        obj.data.polygons.foreach_set('use_smooth', [True]*len(obj.data.polygons))
    if surface == face:
        obj.shape_key_add(name="Basis")
        for label, offsets in morphs.items():
            shape = obj.shape_key_add(name=label, from_mix=False)
            for index,co in offsets:
                shape.data[index].co = co
print("Lock count:",len(guides))
bpy.ops.export_scene.gltf(filepath=str(out/"mahan.glb"),export_format='GLB',export_yup=True,export_extras=True,export_image_format="JPEG",export_jpeg_quality=96)

# The authoring file holds separate editable strands, with material slots for silver hair.
data = bpy.data.curves.new("Loose curls", "CURVE")
data.dimensions = '3D'
data.bevel_depth = .0052
data.bevel_resolution = 0
for name,tint in [("Espresso hair",(.012,.008,.007,1)),("Pewter",(.22,.19,.17,1))]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = tint
    mat.use_nodes = True
    shader = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    shader.inputs['Base Color'].default_value = tint
    shader.inputs['Roughness'].default_value = .77
    data.materials.append(mat)
for guide in guides+whiskers:
    pts = [V(guide[j:j+3]) for j in range(1,len(guide),4)]
    planes = []
    u = V((0,0,1))
    for i,p in enumerate(pts):
        tangent = (pts[min(len(pts)-1,i+1)]-pts[max(i-1,0)]).normalized()
        v = tangent.cross(u).normalized()
        u = v.cross(tangent)
        planes.append((u,v))
    for k in range(11 if guide[0]<0 else 15 if guide[0]==2 else 68):
        spline = data.splines.new('POLY')
        spline.points.add(len(pts)-1)
        spline.material_index = int(guide[0]==1 and rng.random()<.14)
        phi,twist,r = rnd(0,tau),rnd(-2,2),sqrt(rng.random())*1.14
        for i,(pt,(u,v)) in enumerate(zip(pts,planes)):
            t = i/(len(pts)-1)
            a = phi+t*twist+.15*sin(t*12+phi)
            width = r*guide[i*4+4]*(1+.17*sin(t*15+phi))+(.005 if guide[0]<0 else .024)*sin(t*16+twist)
            q = pt+width*(cos(a)*u+sin(a)*v)
            spline.points[i].co = (*blender(q),1)
            spline.points[i].radius = min(1,(1-t)*5+.05)*(.61 if guide[0]<0 else 1)
hair = bpy.data.objects.new("Groom",data)
bpy.context.collection.objects.link(hair)
hair.parent = head
del head['groom']
bpy.ops.wm.save_as_mainfile(filepath=str(out/"Mahan.blend"))


