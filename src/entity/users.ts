import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  BeforeInsert,
  BeforeUpdate,
} from 'typeorm';
import bcrypt from 'bcryptjs';
import { Situations } from './situations';

// formato de um hash bcrypt: $2a$/$2b$/$2y$ + custo (2 dígitos) + $ + 53 caracteres
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

@Entity('users')
export class Users {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: 'varchar', length: 255 })
  name!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  // select: false -> a senha não é carregada nas consultas (find, findOne...) nem
  // devolvida pela API; quem precisar dela (ex.: login) pede explicitamente
  @Column({ type: 'varchar', length: 255, select: false })
  password!: string;

  // chave (token) para recuperar a senha: nula até o usuário pedir a recuperação.
  // select: false -> assim como a senha, nunca é devolvida pela API (quem tivesse
  // essa chave poderia trocar a senha do usuário)
  @Column({ type: 'varchar', length: 255, nullable: true, unique: true, select: false })
  recoverPassword!: string | null;

  @Column()
  situationId!: number;

  @CreateDateColumn({ type: 'timestamp' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamp' })
  updatedAt!: Date;

  // Muitos usuários para uma situação
  @ManyToOne(() => Situations, (situation) => situation.users)
  @JoinColumn({ name: 'situationId' })
  situation!: Situations;

  // Criptografa a senha automaticamente antes de cadastrar (insert) e antes de
  // atualizar (update): os controllers e o seed só passam a senha em texto puro.
  // Atenção: o TypeORM só chama esses métodos para objetos da entidade, ou seja,
  // criados com repository.create() ou buscados do banco (find/findOne).
  @BeforeInsert()
  @BeforeUpdate()
  async hashPassword(): Promise<void> {
    // sem senha (ex.: edição de nome/e-mail, em que a senha não é carregada): nada a fazer.
    // Se já for um hash bcrypt, não criptografa de novo: um usuário buscado com a
    // senha e salvo outra vez ficaria com o hash do hash, e não conseguiria mais entrar
    if (this.password && !BCRYPT_HASH.test(this.password)) {
      this.password = await bcrypt.hash(this.password, 10);
    }
  }

  // Compara a senha digitada (texto puro) com o hash salvo no banco.
  // Retorna true se forem a mesma senha. Atenção: o usuário precisa ter sido
  // buscado com a senha (select: { password: true }), senão this.password é undefined.
  async comparePassword(password: string): Promise<boolean> {
    return bcrypt.compare(password, this.password);
  }
}
