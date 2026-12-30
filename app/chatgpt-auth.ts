import { headers } from "next/headers";
import { redirect } from "next/navigation";

export type ChatGPTUser = {
  userId: string;
  displayName: string;
  email: string;
  fullName: string | null;
};

// Compatibility type for existing permission checks. Only Worker-verified sessions supply identity.
export async function getChatGPTUser():Promise<ChatGPTUser|null>{
  const h=await headers(), userId=h.get('x-workbench-id'), email=h.get('x-workbench-email');
  return userId&&email?{userId,email,displayName:email,fullName:null}:null;
}
export async function requireChatGPTUser(_returnTo:string):Promise<ChatGPTUser>{
  const user=await getChatGPTUser();
  if(!user)redirect('/auth/login');
  return user;
}
