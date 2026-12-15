---
numbering: none
---

<h1 class="not-prose" style="font-weight:bold; font-size:2em; line-height:1.75; margin:0 0 1.25rem; color:var(--tw-prose-body);">Kerui Shen（沈可瑞）</h1>

## About Me

I am a senior undergraduate in **Computer Science and Technology** at **Xi'an Jiaotong University (XJTU)**. I will pursue my **master's** degree at XJTU under the supervision of [Prof. Danfeng Shan](https://dfshan.github.io/).

My research interests lie in **computer networks** and **AI infrastructure**. I am particularly interested in how network design affects the performance and reliability of **large language model (LLM)** inference at scale.

## Education

<div class="me-edu-list">
  <div class="me-edu-item">
    <img src="/images/xjtu-emblem.svg" alt="Xi'an Jiaotong University" class="me-edu-logo" data-no-zoom width="52" height="52" loading="lazy" decoding="async" />
    <div class="me-edu-body">
      <div class="me-edu-header">
        <div class="me-edu-school">Xi'an Jiaotong University</div>
        <div class="me-edu-period">Sep 2027 – Jun 2030 (Expected)</div>
      </div>
      <div class="me-edu-degree">Incoming Master's Student</div>
    </div>
  </div>

  <div class="me-edu-item">
    <img src="/images/xjtu-emblem.svg" alt="Xi'an Jiaotong University" class="me-edu-logo" data-no-zoom width="52" height="52" loading="lazy" decoding="async" />
    <div class="me-edu-body">
      <div class="me-edu-header">
        <div class="me-edu-school">Xi'an Jiaotong University</div>
        <div class="me-edu-period">Sep 2023 – Jun 2027 (Expected)</div>
      </div>
      <div class="me-edu-degree">B.Eng. in Computer Science and Technology</div>
      <div class="me-edu-meta">GPA: 3.76 / 4.30<br />Cumulative Rank: 28 / 191 (Junior Year: 15 / 191)</div>
    </div>
  </div>
</div>

<details class="me-details">
<summary>Selected Core Courses</summary>

| Course Title                     |   Score    | Credits | Term                    |
| :------------------------------- | :--------: | :-----: | :---------------------- |
| Linear Algebra                   |     95     |   4.0   | Fall 2023               |
| Advanced Mathematics             | 91.5 (Avg) |  13.0   | Fall 2023 – Spring 2024 |
| Discrete Mathematics             |     91     |   4.0   | Spring 2024             |
| Introduction to Computer Systems |     94     |   4.0   | Fall 2024               |
| Operating Systems                |     91     |   3.0   | Spring 2025             |
| Computer Networks                |     90     |   3.0   | Fall 2025               |
| Fundamentals of Programming      |     97     |   3.0   | Fall 2023               |
| Object-Oriented Programming      |     93     |   2.5   | Spring 2024             |
| Data Structures and Algorithms   |     91     |   3.5   | Fall 2024               |
| Artificial Intelligence          |     94     |   2.5   | Spring 2026             |

</details>

## Publications & Patents

### Publications

- Jinshan Liu, Haoran Qin, Xiaobing Tu, Jiacheng Liu, Jiahui Hu, Zhengan Yan, Yukun Xie, **Kerui Shen**, et al. "[LinCa: Accelerating Diffusion Models via Learnable Decomposed Feature Caching](https://doi.org/10.1007/978-3-032-37553-7_26)." *European Conference on Computer Vision (ECCV)*, 2026, pp. 463–481. [[arXiv](https://arxiv.org/abs/2608.17973)] [[Code](https://github.com/QHR69/LinCa)]

- Jie Ren, Chaoqun Dang, **Kerui Shen**, Lei Lu. "[Multi-Scale Positional Reconstruction With Cross-Level Feature Fusion for Few-Shot Fine-Grained Image Classification](https://doi.org/10.1111/exsy.70524)." *Expert Systems*, 44(1), e70524, 2027.

- Zhizhou Huang, Youmu Zhang, Chuanhao Lin, Quan Zhao, **Kerui Shen**, Lei Lu. "Zero-Query Decision-Based Black-Box via Sliding Window Patch Fusion." *Proceedings of the 3rd International Symposium on IoT and Intelligent Robotics (IoTIR 2026)*, Springer LNEE, Vol. 1752, 2027. *(To appear)*

### Patents

- Lei Lu, Yu Wang, Xinling Wang, **Kerui Shen**, et al. "A LoRa-based Long-distance Multimodal Data Wireless Transmission Method." *Chinese Invention Patent Application* No. 202511641960.0, Pub. No. [CN121334758A](https://patents.google.com/patent/CN121334758A/zh). *(Under Substantive Examination)*

- Lei Lu, Zhenyuan Chen, Xinling Wang, Shenyi He, **Kerui Shen**, et al. "An Edge-side Data Perception and Full-process Automatic Acquisition Method for Tunnel Safety Monitoring." *Chinese Invention Patent Application* No. 202511641969.1, Pub. No. [CN121542334A](https://patents.google.com/patent/CN121542334A/zh). *(Under Substantive Examination)*

## Research & Projects

**Buffer Requirements and Performance of RDMA Networks under Per-Packet Load Balancing** | *Undergraduate Thesis (Ongoing)* | *2026 – Present*

**Data Center Networking, SDN & User-Space TCP Stack** | *Course Project* | *Spring 2026*

- Implemented a multi-connection user-space TCP stack in C using raw sockets, supporting 3-way handshake, 4-way teardown, sliding-window flow control, TCP slow start, out-of-order reassembly, timeout retransmission, and an HTTP service.
- Built a *k* = 4 Fat-Tree topology in Mininet (resolving BGP AS-reuse black holes and verifying STP loop prevention), developed an OpenFlow SDN controller over Open vSwitch (L2 self-learning, broadcast loop suppression, LLDP/Echo minimum-delay routing, and link-failure failover), and verified forwarding invariants using VeriFlow.

**Edge-Side Distributed Visual Perception & Heterogeneous Communication System** | *Project Lead, National Undergraduate Innovation Program* | *Sep 2025 – Jun 2026*

> *Yielded two Chinese patent applications (under substantive examination).*

- Designed an edge architecture separating a dual-Raspberry Pi vehicle platform from dedicated NVIDIA Jetson compute nodes, using a RabbitMQ topic-based messaging bus to decouple on-board motion control from off-board YOLO/SAM visual inference.
- Deployed a mobile data gateway combining 4G and LoRa links for long-distance (1.3 km) multimodal data transmission in field tunnel environments.
- Handled on-site edge deployment, resolved NAT address overlap across cascaded routers, and configured static routing for cross-subnet device access.

## Honors & Awards

- **First-Class University Scholarship**, Xi'an Jiaotong University *(2025–2026)*
- **Second-Class University Scholarship**, Xi'an Jiaotong University *(2024–2025)*
- **Third-Class University Scholarship**, Xi'an Jiaotong University *(2023–2024)*

## Skills

- **Languages:** C, C++, Python, Shell (Bash)
- **Systems & Networking:** Linux, TCP/IP, Socket Programming
- **Infrastructure & Hardware:** Docker, Docker Compose, RabbitMQ, NVIDIA Jetson, Raspberry Pi, LoRa

## Contact

Email: <shen_kerui@stu.xjtu.edu.cn> / <2943812220@qq.com> (preferred)
