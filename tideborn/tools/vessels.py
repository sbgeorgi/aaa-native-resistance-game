"""The Santa Brisa, an ocean-going caravel, and a carved coastal canoe."""
rope='493729'
dark='392423'
gold='f6b961'
varnish='b38662'
gunwale='573224'
accent='ae2820'
ochre='feab35'


def sail(m,x,y,z,w,h,t,angle,reef=0):
    def pt(u,v):
        width=w*(1+.125*(1-v))
        belly=sin(pi*v)*.86+sin(pi*u)*.15
        return local((x,y,z),((u-.5)*width+(1-v)*reef,(v-1)*h+.28*sin(pi*u)*(1-v),-.22-h*.21*belly+sin(u*22)*.055),angle)
    points=[[pt(i/12,j/9) for i in range(13)] for j in range(10)]
    m.grid(points,white,t,tint=lambda u,v:shade(white,.86+.09*sin(v*pi)+.045*sin(u*19)))
    ends=[local((x,y,z),(s*w*.565,-.006,-.18),angle) for s in [-1,1]]
    m.line(ends,.091,'b68444',9,7)
    for path in (points[0],points[-1],[row[0] for row in points],[row[-1] for row in points]):
        m.line(path,.026,'b68e56',n=4)
    for i in [3,6,9]:
        m.line([row[i]+V((0,0,-.011)) for row in points],.012,'cba979',n=3)
    for sign in [-1,1]:
        m.line([ends[sign==1],(0,y+1.21,z)],.021,rope,n=4)
        m.line([pt(1 if sign==1 else 0,0),(3.53*sign,3,z+1.8)],.019,rope,n=4)


def caravel():
    clear()
    m=Part('Brisa')
    # The main hull is lofted through frames, with a raised fore and aft deck.
    zs=[-12,-11.4,-10.2,-8.3,-6,-3,0,2.7,5,7.2,8.7,10.1]
    ws=[.07,.71,1.62,2.78,3.49,3.73,3.78,3.77,3.68,3.57,3.24,2.87]
    lift=[1.94,1.5,1.18,.74,.39,.12,0,.05,.2,.4,.83,1.31]
    forms=[(-1.81,.08),(-1.42,.42),(-.84,.715),(-.04,.881),(.63,.966),(1.25,1),(1.81,.993),(2.28,.977),(2.71,.936)]
    def section(i,y,s,f):
        return (s*ws[i]*f,y+lift[i],zs[i])
    for s in [-1,1]:
        for a,b in [(0,4),(4,7),(7,11)]:
            m.grid([[section(i,y,s,f) for i in range(a,b+1)] for y,f in forms],white,4,flip=s>0,
                   tint=lambda u,v:shade('f0d3b3',.51+.44*v))
        for j,c in [(3,dark),(5,dark),(7,gold),(8,dark)]:
            y,f=forms[j]
            m.line([section(i,y,s,f) for i in range(12)],.109 if c==dark else .06,c,n=6)
        for j in range(3):
            m.line([section(i,2.73+j*.287,s,.942) for i in range(12)],.051,gold if j==2 else dark,n=5)
        for i in range(11):
            zi,zj=zs[i],zs[i+1]
            for k in range(3):
                u=k/3
                y=lift[i]*(1-u)+lift[i+1]*u
                w=(ws[i]*(1-u)+ws[i+1]*u)*s
                z=zi*(1-u)+zj*u
                m.line([(w*.94,y+2.67,z),(w*.94,y+3.33,z)],.057,gunwale,n=5)
            if i in range(3,11):
                a=atan2(ws[i+1]-ws[i],zj-zi)*s
                for u in [.24,.75] if i in [4,5,6,7] else [.5]:
                    center=((ws[i]*(1-u)+ws[i+1]*u)*s,1.77+lift[i]*(1-u)+lift[i+1]*u,zi*(1-u)+zj*u)
                    m.box(center,(.086,.812,.811),gunwale,a=a)
                    m.box(local(center,(.056*s,0,0),a),(.046,.557,.585),'1c1617',a=a)
                    m.box(local(center,(.049*s,.34,0),a),(.25,.09,.82),gold,a=a)
    m.grid([[section(i,2.70,s,.94) for s in [-1,1]] for i in range(12)],white,13,flip=True)
    m.grid([[section(11,y,s,f) for s in [-1,1]] for y,f in forms],white,4)
    m.line([(0,-.81,-11.43),(0,.943,-11.98),(0,3.47,-12.08),(0,4.92,-12.32)],[.31,.19,.18,.21],gunwale,n=7)
    m.line([(0,3.11,-12.16),(0,4.37,-12.41),(0,4.96,-12.48)],[.122,.174,.087],white,8,n=8)
    m.torus((0,4.341,-12.415),.276,.081,gold,n=12)
    m.box((0,4.13,8.54),(5.74,2.06,3.87),white,4)
    for j in [3.78,4.88,5.13]:
        m.box((0,j,8.54),(5.95,.09,4),gold)
    m.box((0,5.191,8.54),(5.826,.026,3.92),white,13)
    m.box((0,5.678,7.841),(.243,1.016,.356),white,4)
    m.torus((0,6.131,8.064),.429,.04,gunwale,n=18)
    for i in range(6):
        a=i*tau/12
        m.line([(s*.593*cos(a),6.13+s*.593*sin(a),8.08) for s in [-1,1]],.035,varnish,n=5)
    m.ball((0,6.138,8.087),.124,gold,n=7,m=4)
    for i in range(9):
        m.box(((i-4)*.58,4.35,10.504),(.42,.646,.048),dark)
        m.box(((i-4)*.58,4.35,10.55),(.351,.55,.047),'f8bc67')
        m.box(((i-4)*.58,4.35,10.608),(.037,.6,.04),dark)
    for s in [-1,1]:
        for i in range(6):
            m.box((2.87*s,4.35,7+i*.58),(.131,.61,.44),dark)
            m.box((2.947*s,4.35,7+i*.58),(.033,.51,.354),'ffb64d')
    m.line([(-2.81,5.72,6.67),(-2.81,5.72,10.48),(2.81,5.72,10.48),(2.81,5.72,6.67)],.075,gunwale,n=4)
    for i in range(17):
        m.box(((i-8)*.345,5.4,10.462),(.086,.64,.086),dark)
    for side in [-1,1]:
        for i in range(11):
            m.box((side*2.82,5.4,6.69+i*.379),(.085,.64,.085),dark)
    for i in range(10):
        m.box((.02,2.8+.26*i,4.43+.25*i),(1.56,.16,.3),white,4)
    m.line([(0,3.38,-8),(0,6.52,-17.8)],[.271,.107],varnish,t=9)
    m.line([(0,6.37,-17.39),(0,15.043,-6.3),(0,20.62,.362),(0,13.2,6.33),(0,4.95,10.4)],.036,rope,n=5)
    for s in [-1,1]:
        m.line([(0,6.44,-17.58),(s*2.65,3.77,-8.54)],.029,rope,n=4)
    # Masts, crow's nests, ratlines, stays and linen panels.
    for j,(z,top) in enumerate([(-6.30,15.8),(.362,21.02),(6.33,14.04)]):
        t=top-5.49 if j<2 else top-3.5
        if j==1:t=13.44
        m.line([(0,2.28,z),(0,t,z),(0,top,z)],[.271,.185,.083],white,9,10)
        m.loft([(t-.64,.327,.327,z),(t-.27,.887,.887,z),(t+.47,.923,.923,z)],white,4,n=13)
        m.loft([(t+.44,.937,.937,z),(t+.57,.938,.938,z)],gold,n=13)
        for s in [-1,1]:
            def rig(u,v):
                return (s*(3.35*(1-v)+.42*v),3.04*(1-v)+t*v,z+(.29+1.7*u)*(1-v)+.32*u*v)
            for i in range(5):
                m.line([rig(i*.25,0),rig(i*.25,1)],.035,rope,n=3)
            for i in range(14):
                m.line([rig(0,i*.065),rig(1,i*.065)],.021,rope,n=3)
            for i in [2,4]:
                m.line([(3.37*s,3.61,z+i*.8),(0,top-.58,z)],.023,rope,n=4)
        if j<2:
            sail(m,0,t-.129,z,[8.37,11.81][j],[5.29,8.25][j],3,.219)
            sail(m,0,top-1.39,z,[5.54,7.85][j],[3.35,5.18][j],2,.17)
        else:
            sail(m,0,top-1.65,z,5.98,5.77,3,-.551,reef=1.98)
        for k,(start,end) in enumerate([(1,.723),(.723,.35),(.35,.06)] if j==1 else [(1,.06)]):
            m.grid([[(.261*sin(i)+.28*i,top-v*.97+.082*sin(i*1.23)+.028*i,z+i*.238) for i in range(11)] for v in [start,end]],ochre if k==1 else accent)
        m.ball((0,top,z),.153,gold,n=8,m=5)
    m.finish()
    export('caravel')


def canoe():
    clear()
    m=Part('Canoa')
    zs=[-3.73,-3.46,-3.09,-2.51,-1.79,0,1.93,2.58,3.16,3.53]
    ws=[.026,.119,.264,.458,.639,.709,.64,.522,.281,.04]
    rise=[.821,.557,.344,.16,.04,0,.022,.11,.264,.6]
    for side in [-1,1]:
        def ring(y,scale):
            return [(side*scale*ws[i],y+rise[i],z) for i,z in enumerate(zs)]
        m.grid([ring(y,r) for y,r in [(-.36,.11),(-.214,.59),(-.04,.862),(.098,.95),(.261,1),(.427,1.03)]],white,4,flip=side>0)
        m.grid([ring(y,r) for y,r in [(-.151,.459),(.079,.807),(.4,.94)]],'b18b72',4,flip=side<0)
        m.grid([ring(.122,1.01),ring(.332,1.055)],white,11,flip=side>0)
        m.line(ring(.427,1),.056,'9e4823',n=7)
        m.line(ring(.345,1.052),.02,'fcca6f',n=5)
    for z in [-2.14,-1.31,-.18,.926,1.86]:
        m.box((0,.278,z),(1.11 if abs(z)>1.8 else 1.31,.078,.322),white,4)
    m.box((0,-.012,0),(.851,.098,4.82),white,4)
    m.box((.01,.329,-1.311),(1.03,.038,.352),white,1)
    for z in [-.707,1.368]:
        m.line([(-.69,.486,z),(.79,.495,z),(1.82,.25,z)],.053,white,9,8)
        for x,y in [(-.64,.485),(.72,.485),(1.79,.24)]:
            for k in [-1,1]:
                m.line([(x-.036,y,z-.08),(x+.03*k,y,z+.08)],.029,'e4b474',n=5)
    m.line([(1.82,.51,-2.216),(1.82,.083,-1.486),(1.82,.068,1.83),(1.82,.32,2.38)],[.028,.175,.171,.035],white,9,10)
    for k in [-1,1]:
        m.line([(0,.48,2.94*k),(0,.927,3.39*k),(0,1.229,3.61*k)],[.177,.143,.067],white,11,n=9)
        m.ball((0,1.231,k*3.61),.077,'d5a051',n=7,m=5)
    m.finish()
    export('canoe')

def launch():
    clear()
    m=Part('Launch')
    sections=[(-4.32,.029,.46),(-3.76,.686,.25),(-3.02,1.074,.14),(-1.62,1.321,.03),(1.36,1.299,0),(2.997,1.126,.114),(3.84,.966,.218)]
    frames=[(-.642,.211),(-.357,.722),(.029,.907),(.481,1),(.825,1)]
    for s in [-1,1]:
        def rail(y,q=1):
            return [(s*q*w,h+y,z) for z,w,h in sections]
        m.grid([rail(y,scl) for y,scl in frames],white,4,flip=s>0)
        m.grid([rail(y,scl*.879) for y,scl in frames],'bb9373',4,flip=s<0)
        m.line(rail(.819,.954),.102,gunwale,n=6)
        m.line(rail(.577),.034,gold,n=6)
        for i in range(7):
            z=-2.56+i*.92
            m.line([(s*1.019,.687,z),(s*1.158,.918,z),(s*1.292,1.79,z-.57)],[.049,.047,.066],varnish,n=5)
    m.box((0,.46,.112),(2.129,.094,6.411),white,13)
    m.box((0,.39,3.784),(1.85,1.328,.177),white,4)
    m.line([(0,.46,3.42),(0,3.65,3.42)],.048,rope,n=7)
    m.grid([[(i*.145,y+.061*sin(i),3.427+.097*cos(i)) for i in range(10)] for y in [2.64,3.55]],white,3)
    m.finish()
    export('launch')

caravel()
canoe()
launch()