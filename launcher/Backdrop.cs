using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Reflection;
using System.Collections.Generic;

// Software projected 3D globe. The sampled land coordinates come from Natural Earth.
internal sealed class Backdrop : IDisposable {
    internal const int Width=840, Height=464;
    const float CX=600, CY=194, R=155;
    const double Rad=Math.PI/180;
    readonly Bitmap sky = new Bitmap(Width,Height);
    readonly Bitmap haze = new Bitmap(128,128);
    readonly List<V> land = new List<V>();
    readonly Brush[] inks = new Brush[64];
    double yaw;
    static readonly double tilt=5*Rad, roll=-13*Rad;
    static readonly double ct=Math.Cos(tilt),st=Math.Sin(tilt),cr=Math.Cos(roll),sr=Math.Sin(roll);
    readonly V[] cities = {
        Globe(-25.43,-49.27),Globe(43.65,-79.38),Globe(38.72,-9.14),
        Globe(51.51,-.12),Globe(19.43,-99.13),Globe(-33.92,18.42),Globe(-34.61,-58.38),
        Globe(35.68,139.69),Globe(1.35,103.82),Globe(-33.87,151.21),Globe(25.20,55.27)
    };
    readonly int[,] edges={{0,1},{2,0},{1,3},{4,0},{0,5},{6,0},{4,1},{5,2},{3,10},{8,7},{9,8},{10,8},{3,7}};
    struct V {
        public double x,y,z;
        public V(double a,double b,double c){x=a;y=b;z=c;}
        public static V Mix(V a,V b,double t,double h) {
            double x=a.x*(1-t)+b.x*t,y=a.y*(1-t)+b.y*t,z=a.z*(1-t)+b.z*t;
            double k=(1+h*Math.Sin(t*Math.PI))/Math.Sqrt(x*x+y*y+z*z);
            return new V(x*k,y*k,z*k);
        }
    }
    struct ScreenPoint {
        public PointF p;
        public double z;
        public bool visible;
    }
    static V Globe(double lat,double lon) {
        double m=Math.Cos(lat*Rad);
        return new V(m*Math.Sin(lon*Rad),Math.Sin(lat*Rad),m*Math.Cos(lon*Rad));
    }
    double ca,sa;
    ScreenPoint Project(V v) {
        double x=v.x*ca+v.z*sa,z=-v.x*sa+v.z*ca,y=v.y*ct-z*st;
        z=v.y*st+z*ct;
        double scale=R*Math.Sqrt(35)/(6-z);
        double dx=(x*cr-y*sr)*scale,dy=-(x*sr+y*cr)*scale;
        return new ScreenPoint{p=new PointF((float)(CX+dx),(float)(CY+dy)),z=z,
            visible=z>1.0/6 || dx*dx+dy*dy>R*R};
    }
    internal static GraphicsPath Round(float x,float y,float w,float h,float r) {
        var gp=new GraphicsPath();
        gp.AddArc(x,y,r*2,r*2,180,90);
        gp.AddArc(x+w-2*r,y,r*2,r*2,270,90);
        gp.AddArc(x+w-2*r,y+h-2*r,r*2,r*2,0,90);
        gp.AddArc(x,y+h-2*r,r*2,r*2,90,90);
        gp.CloseFigure(); return gp;
    }
    static Color C(int hex,int alpha=255){return Color.FromArgb(alpha,hex>>16,(hex>>8)&255,hex&255);}
    static void Text(Graphics g,string s,float x,float y,float size,int color,string font="Segoe UI",bool right=false) {
        using(var f=new Font(font,size,FontStyle.Regular,GraphicsUnit.Pixel))
        using(var b=new SolidBrush(C(color))) {
            if(right)x-=g.MeasureString(s,f,2000,StringFormat.GenericTypographic).Width;
            g.DrawString(s,f,b,x,y,StringFormat.GenericTypographic);
        }
    }
    static void Glow(Graphics g,float x,float y,float w,float h,int tint,int alpha) {
        using(var path=new GraphicsPath()){
            path.AddEllipse(x-w/2,y-h/2,w,h);
            using(var b=new PathGradientBrush(path)) {
                b.CenterColor=C(tint,alpha); b.SurroundColors=new[]{C(tint,0)};
                g.FillPath(b,path);
            }
        }
    }
    public Backdrop() {
        using(var reader=new BinaryReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("land.bin")))
            while(reader.BaseStream.Position<reader.BaseStream.Length)land.Add(Globe(reader.ReadInt16()/100.0,reader.ReadInt16()/100.0));
        for(int i=0;i<inks.Length;i++){
            double k=i/63.0;
            inks[i]=new SolidBrush(Color.FromArgb(255,(int)(38+102*k),(int)(77+162*k),(int)(169+86*k)));
        }
        using(var g=Graphics.FromImage(haze)) Glow(g,64,64,124,124,0x35ceff,165);
        using(var g=Graphics.FromImage(sky)){
            g.SmoothingMode=SmoothingMode.AntiAlias;
            g.Clear(C(0x070c1b));
            Glow(g,620,170,940,740,0x133da7,125);
            Glow(g,820,315,610,530,0x6028c6,80);
            Glow(g,83,10,635,555,0x18316d,82);
            Glow(g,520,107,410,372,0x107ff5,95);
            var rand=new Random(901);
            for(int i=0;i<590;i++) {
                int x=rand.Next(Width),y=rand.Next(380);
                if(x<330 && i%6!=0)continue;
                int a=rand.Next(26,160);
                using(var b=new SolidBrush(C(0xa3daff,a))) g.FillEllipse(b,x,y,a>135?1.6f:1,a>135?1.6f:1);
            }
            for(int i=85;i>=0;i--) {
                float rr=R+i;
                using(var b=new SolidBrush(C(i<9?0x49dfff:0x226bff,(int)(64*Math.Exp(-i/11.0)))))
                    g.FillEllipse(b,CX-rr,CY-rr,rr*2,rr*2);
            }
            using(var b=new LinearGradientBrush(new PointF(CX-R,CY-R),new PointF(CX+R,CY+R),C(0x0e53a1),C(0x030723)))
                g.FillEllipse(b,CX-R,CY-R,R*2,R*2);
            var clip=g.Save();
            g.SetClip(new RectangleF(CX-R,CY-R,R*2,R*2));
            using(var circle=new GraphicsPath()){
                circle.AddEllipse(CX-R,CY-R,R*2,R*2);g.SetClip(circle);
                Glow(g,652,226,484,456,0x030722,234);
                Glow(g,680,343,270,277,0x4b15ce,123);
                Glow(g,507,67,214,164,0x1da3ff,122);
            }
            g.Restore(clip);
            using(var p=new Pen(C(0x78dfff,175),1.2f))g.DrawEllipse(p,CX-R,CY-R,R*2,R*2);
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("brand.png"))
            using(var logo=Image.FromStream(stream)) {
                g.InterpolationMode=InterpolationMode.HighQualityBicubic;
                g.DrawImage(logo,new Rectangle(44,29,35,38),0,0,55,60,GraphicsUnit.Pixel);
            }
            Text(g,"Empresarial Web",92,34,20,0xe8f4ff,"Segoe UI Semibold");
            Text(g,"Muse",37,117,85,0xf6f9ff,"Segoe UI Semibold");
            Text(g,"para Windows",45,223,25,0xb3c3e1);
            using(var b=new LinearGradientBrush(new Point(47,279),new Point(123,279),C(0x4ae4ff),C(0x8562fe)))
            using(var p=new Pen(b,3)){p.StartCap=p.EndCap=LineCap.Round;g.DrawLine(p,47,279,122,279);}
            using(var b=new SolidBrush(C(0x080e20,228)))g.FillRectangle(b,0,366,Width,98);
            using(var p=new Pen(C(0x7e9fff,58)))g.DrawLine(p,0,366,Width,366);
        }
    }

    void Grid(Graphics g) {
        using (var p=new Pen(C(0x88cfff,32),.75f)) {
            for(int row=0;row<18;row++){
                ScreenPoint last=new ScreenPoint();
                for(int i=0;i<=96;i++){
                    var curr=Project(row<9 ? Globe(-80+row*20,i*3.75) : Globe(i*1.875-90,(row-9)*20));
                    if(curr.z>.1667 && last.z>.1667)g.DrawLine(p,last.p,curr.p);
                    last=curr;
                }
            }
        }
    }
    void Routes(Graphics g,double time) {
        for(int j=0;j<edges.GetLength(0);j++){
            var a=cities[edges[j,0]];var b=cities[edges[j,1]];
            if(Project(a).z<0 && Project(b).z<0)continue;
            double progress=(time*(.23+.027*(j%4))+j*.312)%1;
            int tint=j%3==1?0xbca6ff:0x68e8ff;
            var last=Project(a);
            using(var line=new Pen(C(tint,130),1.15f)){
                for(int i=1;i<=64;i++){
                    var now=Project(V.Mix(a,b,i/64.0,.13+.09*(j%3)));
                    if(last.visible && now.visible){
                        g.DrawLine(line,last.p,now.p);
                        double behind=progress-i/64.0;
                        if(behind>0 && behind<.19)
                          using(var tail=new Pen(C(0xf2ffff,(int)(250*(1-behind/.19))),2))g.DrawLine(tail,last.p,now.p);
                    }
                    last=now;
                }
            }
            var pt=Project(V.Mix(a,b,progress,.13+.09*(j%3)));
            if(pt.visible)Beacon(g,pt.p,2,15);
        }
        for(int i=0;i<cities.Length;i++){
            var point=Project(cities[i]); if(point.z<.167)continue;
            var q=point.p;
            double wave=(time*.53+i*.17)%1;
            float r=5+(float)wave*12;
            using(var p=new Pen(C(0x62eaff,(int)(180*(1-wave))),1.25f))g.DrawEllipse(p,q.X-r,q.Y-r,2*r,2*r);
            Beacon(g,q,i==0?4.2f:3,i==0?35:19);
        }
        var curitiba=Project(cities[0]);
        if(curitiba.z>.44) {
            float x=curitiba.p.X-45,y=curitiba.p.Y+15;
            using(var shape=Round(x,y,90,26,8))
            using(var bg=new SolidBrush(C(0x081833,232)))
            using(var border=new Pen(C(0x60e8ff,145))) {g.FillPath(bg,shape);g.DrawPath(border,shape);}
            Text(g,"Curitiba",x+21,y+4,13,0xc4f8ff,"Segoe UI Semibold");
        }
    }
    void Beacon(Graphics g,PointF q,float radius,float glow) {
        g.DrawImage(haze,q.X-glow,q.Y-glow,glow*2,glow*2);
        g.FillEllipse(Brushes.White,q.X-radius,q.Y-radius,radius*2,radius*2);
    }
    public static int Hit(Point p) {return p.Y<56 && p.X>740 ? (p.X>787?2:1):0;}
    public void Draw(Graphics g,double time,string status,int percent,string version,int hover) {
        g.DrawImageUnscaled(sky,0,0);
        g.SmoothingMode=SmoothingMode.AntiAlias;
        g.TextRenderingHint=TextRenderingHint.AntiAliasGridFit;
        yaw=(49+21*Math.Sin(time*.19))*Rad;
        ca=Math.Cos(yaw);sa=Math.Sin(yaw);
        var clip=g.Save();
        g.SetClip(new Rectangle(0,0,Width,366));
        Grid(g);
        foreach(var v in land) {
            ScreenPoint d=Project(v);
            if(d.z<.167)continue;
            int k=(int)(20+30*d.z-.12*(d.p.Y-CY)-.084*(d.p.X-CX)+5*Math.Sin(4*v.x+time));
            float r=(float)(.53+.62*d.z);
            g.FillEllipse(inks[Math.Max(0,Math.Min(k,63))],d.p.X-r,d.p.Y-r,2*r,2*r);
        }
        Routes(g,time);
        g.Restore(clip);
        if(hover>0)using(var h=new SolidBrush(C(hover==2?0xe44562:0x4b669a,176)))g.FillEllipse(h,hover==2?792:748,12,32,32);
        using(var p=new Pen(C(0xc2cde6),1.5f)){
            g.DrawLine(p,758,29,770,29);g.DrawLine(p,803,23,813,33);g.DrawLine(p,813,23,803,33);
        }
        Text(g,version,46,301,14,0x92acf0,"Segoe UI Semibold");
        Text(g,status,43,388,16,0xe8efff,"Segoe UI Semibold");
        if(percent>=0)Text(g,percent+"%",796,387,17,0x7beaff,"Segoe UI Semibold",true);
        using(var track=Round(44,425,752,6,3))
        using(var ground=new SolidBrush(C(0x202e4c)))
        using(var fill=new LinearGradientBrush(new Point(44,0),new Point(796,0),C(0x774dff),C(0x43f2ff))){
            g.FillPath(ground,track);
            var state=g.Save();g.SetClip(track);
            float pos=percent>=0 ? 752*percent/100f : (float)(930*((time*.64)%1)-178);
            if(percent>=0)g.FillRectangle(fill,44,425,pos,6);
            else g.FillRectangle(fill,44+pos,425,178,6);
            g.Restore(state);
            var tip=44+pos+(percent>=0?0:178);
            if(tip>=44 && tip<=796)g.DrawImage(haze,tip-16,416,32,24);
        }
        using(var border=new Pen(C(0x92beff,91)))using(var outline=Round(0,0,Width-1,Height-1,20))g.DrawPath(border,outline);
    }
    public void Dispose(){foreach(var b in inks)b.Dispose();haze.Dispose();sky.Dispose();}
    internal static void Preview() {
        string dir=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"frames");
        Directory.CreateDirectory(dir);
        using(var art=new Backdrop())
        using(var canvas=new Bitmap(Width,Height))
        using(var g=Graphics.FromImage(canvas)){
            for(int i=0;i<120;i++) {
                art.Draw(g,i/24.0,"Baixando componentes do Muse",15+85*i/119,"Primeira instalação",0);
                canvas.Save(Path.Combine(dir,i.ToString("000")+".png"),System.Drawing.Imaging.ImageFormat.Png);
            }
        }
    }
}
